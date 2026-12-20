import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, TransactWriteCommand, PutCommand, DeleteCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { AppError } from "../../middleware/errorHandler.js";

export type Row = { PK: string; SK: string; revision?: string; expiresAtEpochSec?: number;[key: string]: unknown; };
export function ttl(seconds: number) { return Math.floor(Date.now() / 1000) + seconds; }
export function fresh(row: Row | undefined) { return !!row && Number(row.expiresAtEpochSec) > ttl(0); }
export function conflict() {
  return new AppError(409, "CONFLICT", "State has changed. Refresh and retry.");
}
export interface Store {
  get(PK: string, SK: string): Promise<Row | undefined>;
  put(row: Row, previous?: Row): Promise<void>;
  remove(PK: string, SK: string): Promise<void>;
  list(pk: string, prefix: string, limit: number, index?: string, before?: string): Promise<Row[]>;
}
export class Table implements Store {
  private db = DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 2 }), { marshallOptions: { removeUndefinedValues: true } });
  constructor(private TableName: string) { }
  async get(PK: string, SK: string) {
    return (await this.db.send(new GetCommand({ TableName: this.TableName, Key: { PK, SK }, ConsistentRead: true }))).Item as Row | undefined;
  }
  async put(row: Row, previous?: Row) {
    try {
      const write = {
        TableName: this.TableName,
        Item: { ...row, revision: randomUUID() },
        ConditionExpression: previous ? "revision = :rev" : "attribute_not_exists(PK)",
        ExpressionAttributeValues: previous ? { ":rev": previous.revision } : undefined
      };
      if (!row.SK.startsWith("GPS#") || !row.sharing) {
        await this.db.send(new PutCommand(write));
        return;
      }
      // Recheck the assignment and authority in the same write as the fix.
      const check = (SK: string, status: string) => ({
        TableName: this.TableName,
        Key: { PK: row.PK, SK },
        ConditionExpression: "#state = :s",
        ExpressionAttributeNames: { "#state": "status" },
        ExpressionAttributeValues: { ":s": status }
      });
      const task = check("TASK#" + row.SK.slice(4), String(row.phase));
      const claimed = row.phase === "CLAIMED";
      await this.db.send(new TransactWriteCommand({
        TransactItems: [
          { ConditionCheck: check("META", "APPROVED") },
          { ConditionCheck: check("MEMBER#" + row.userId + "#VOLUNTEER#ORGANISATION", "ACTIVE") },
          {
            ConditionCheck: {
              ...task,
              ConditionExpression: task.ConditionExpression +
                " AND volunteerId = :v AND claimedAt = :claim" + (claimed ? " AND claimExpiresAt > :now" : ""),
              ExpressionAttributeValues: {
                ...task.ExpressionAttributeValues,
                ":v": row.userId,
                ":claim": row.claimedAt,
                ...(claimed ? { ":now": new Date().toISOString() } : {})
              }
            }
          },
          { Put: write }
        ]
      }));
    } catch (e) {
      if (e instanceof Error && ["ConditionalCheckFailedException", "TransactionCanceledException"].includes(e.name)) throw conflict();
      throw e;
    }
  }
  async remove(PK: string, SK: string) {
    await this.db.send(new DeleteCommand({ TableName: this.TableName, Key: { PK, SK } }));
  }
  async list(pk: string, prefix: string, limit: number, index = "", before?: string) {
    const res = await this.db.send(new QueryCommand({
      TableName: this.TableName,
      IndexName: index || undefined,
      ConsistentRead: !index,
      KeyConditionExpression: index + "PK = :pk AND begins_with(" + index + "SK, :prefix)",
      ExpressionAttributeValues: { ":pk": pk, ":prefix": prefix },
      Limit: limit,
      ScanIndexForward: false,
      ExclusiveStartKey: before ? { PK: pk, SK: before } : undefined
    }));
    return (res.Items ?? []) as Row[];
  }
}
