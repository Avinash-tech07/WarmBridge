import { configure as serverlessExpress } from "@codegenie/serverless-express";
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
  Context,
  Handler
} from "aws-lambda";
import { createApp } from "./app.js";
import { loadEnv, type ApiEnv } from "./config/env.js";
import {
  resolveRuntimeSecretsFromSsm,
  type SsmParameterReader
} from "./config/ssmSecrets.js";

type HttpApiHandler = Handler<
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2
>;

let cachedInitPromise: Promise<HttpApiHandler> | undefined;

export async function createColdStartLambdaHandler(options?: {
  env?: ApiEnv;
  ssmReader?: SsmParameterReader;
}): Promise<HttpApiHandler> {
  const baseEnv = options?.env ?? loadEnv();
  const resolvedEnv = await resolveRuntimeSecretsFromSsm({
    env: baseEnv,
    reader: options?.ssmReader
  });
  const app = createApp(resolvedEnv);
  return serverlessExpress<
    APIGatewayProxyEventV2,
    APIGatewayProxyStructuredResultV2
  >({
    app,
    eventSourceName: "AWS_API_GATEWAY_V2",
    respondWithErrors: false
  });
}

export async function getLambdaHandler(): Promise<HttpApiHandler> {
  if (!cachedInitPromise) {
    cachedInitPromise = createColdStartLambdaHandler().catch((err) => {
      cachedInitPromise = undefined;
      throw err;
    });
  }
  return cachedInitPromise;
}

export const handler: HttpApiHandler = async (
  event,
  context: Context,
  callback
) => {
  const resolved = await getLambdaHandler();
  return resolved(
    event,
    context,
    callback
  ) as Promise<APIGatewayProxyStructuredResultV2>;
};
