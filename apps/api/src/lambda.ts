import { configure as serverlessExpress } from "@codegenie/serverless-express";
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
  Context,
  Handler
} from "aws-lambda";
import { createApp } from "./app.js";

type HttpApiHandler = Handler<
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2
>;

let cachedHandler: HttpApiHandler | undefined;

export function getLambdaHandler(): HttpApiHandler {
  if (!cachedHandler) {
    const app = createApp();
    cachedHandler = serverlessExpress<
      APIGatewayProxyEventV2,
      APIGatewayProxyStructuredResultV2
    >({
      app,
      eventSourceName: "AWS_API_GATEWAY_V2",
      respondWithErrors: false
    });
  }
  return cachedHandler;
}

export const handler: HttpApiHandler = (event, context: Context, callback) => {
  return getLambdaHandler()(event, context, callback);
};
