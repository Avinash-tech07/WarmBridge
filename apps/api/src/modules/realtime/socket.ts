import { createHash, randomBytes } from "node:crypto";
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from "@aws-sdk/client-apigatewaymanagementapi";
import type { APIGatewayProxyWebsocketEventV2 } from "aws-lambda";
import { createDynamoRepositories } from "../../repositories/dynamodb.repositories.js";
import type { ApiRepositories } from "../../repositories/contracts.js";
import { Table, ttl, fresh, type Store, type Row } from "./store.js";
import { authorize, denied } from "./tracking.js";

export const hash = (ticket: string) => createHash("sha256").update(ticket).digest("hex");
export async function issue(store: Store, userId: string) {
  const ticket = randomBytes(32).toString("hex");
  await store.put({ PK: "TICKET#" + hash(ticket), SK: "ONCE", userId, expiresAtEpochSec: ttl(45) });
  return { ticket };
}
export async function connect(store: Store, id: string, ticket: string) {
  if (!/^[a-f0-9]{64}$/.test(ticket)) throw denied();
  const row = await store.get("TICKET#" + hash(ticket), "ONCE");
  if (!row || !fresh(row) || row.used) throw denied();
  await store.put({ ...row, used: true }, row);
  await store.put({
    PK: "WS#" + id,
    SK: "SESSION",
    connectionId: id,
    userId: row.userId,
    GSI1PK: "USER#" + row.userId,
    GSI1SK: "WS#" + id,
    expiresAtEpochSec: ttl(7200)
  });
}
export async function message(store: Store, repo: ApiRepositories, id: string, body: string) {
  if (body.length > 600) throw denied();
  const input: Command = JSON.parse(body);
  const { action } = input;
  const { orgId, taskId } = action === "subscribe" ? input : { orgId: "", taskId: "" };
  const row = await store.get("WS#" + id, "SESSION");
  if (!row || !fresh(row)) throw denied();
  if (action === "ping") return;
  if (action === "unsubscribe") {
    delete row.GSI2PK;
    delete row.GSI2SK;
  } else if (action === "subscribe" && [taskId, orgId].every(x => typeof x === "string" && /^[\w-]{1,128}$/.test(x))) {
    await authorize(repo, String(row.userId), orgId, taskId);
    row.GSI2PK = "LIVE#" + orgId + "#" + taskId;
    row.GSI2SK = "WS#" + id;
  } else throw denied();
  await store.put(row, row);
}
export const disconnect = (store: Store, id: string) => store.remove("WS#" + id, "SESSION");
const tableName = process.env.DYNAMODB_TABLE_NAME!;
export const store = new Table(tableName);
export const repo = createDynamoRepositories({ tableName, region: process.env.AWS_REGION ?? "ap-south-1" });
export async function handler(event: APIGatewayProxyWebsocketEventV2 & { headers?: Record<string, string>; }) {
  const { connectionId: id, routeKey } = event.requestContext;
  try {
    if (routeKey === "$connect") {
      const origin = event.headers?.origin ?? event.headers?.Origin;
      if (!origin || !process.env.APP_ORIGIN?.split(",").includes(origin)) throw denied();
      await connect(store, id, event.queryStringParameters?.ticket ?? "");
    } else if (routeKey === "$disconnect") await disconnect(store, id);
    else await message(store, repo, id, event.body ?? "");
    return { statusCode: 200, body: "" };
  } catch { return { statusCode: 403, body: "Denied" }; }
}

import type { Signal, Command } from "../../domain/realtime.js";
const gateway = new ApiGatewayManagementApiClient({ endpoint: process.env.WS_ENDPOINT, maxAttempts: 2 });
export async function push(db: Store, row: Row, type: Signal, send = (cmd: PostToConnectionCommand) => gateway.send(cmd)) {
  if (!fresh(row)) return;
  const id = String(row.connectionId);
  try {
    await send(new PostToConnectionCommand({ ConnectionId: id, Data: Buffer.from(JSON.stringify({ type })) }));
  } catch (e) {
    if (e instanceof Error && e.name === "GoneException") await disconnect(db, id);
    else console.warn("WebSocket delivery deferred to REST");
  }
}
