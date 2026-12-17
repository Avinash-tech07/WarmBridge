import http from "node:http";
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
  Context
} from "aws-lambda";
import { describe, expect, it, vi } from "vitest";
import { handler } from "../src/lambda.js";

function createHttpApiV2Event(
  overrides: Partial<APIGatewayProxyEventV2> = {}
): APIGatewayProxyEventV2 {
  const method = overrides.requestContext?.http?.method ?? "GET";
  const path = overrides.rawPath ?? "/health";

  return {
    version: "2.0",
    routeKey: `${method} ${path}`,
    rawPath: path,
    rawQueryString: "",
    headers: {
      host: "api.example.execute-api.ap-south-1.amazonaws.com",
      "user-agent": "vitest-lambda-probe",
      ...(overrides.headers ?? {})
    },
    requestContext: {
      accountId: "000000000000",
      apiId: "warmbridge-http-api",
      domainName: "api.example.execute-api.ap-south-1.amazonaws.com",
      domainPrefix: "api",
      http: {
        method,
        path,
        protocol: "HTTP/1.1",
        sourceIp: "203.0.113.10",
        userAgent: "vitest-lambda-probe"
      },
      requestId: "apigw-req-1",
      routeKey: `${method} ${path}`,
      stage: "$default",
      time: "17/Dec/2026:16:00:00 +0000",
      timeEpoch: 1797523200000,
      ...(overrides.requestContext ?? {})
    },
    isBase64Encoded: false,
    ...overrides
  };
}

function createLambdaContext(): Context {
  return {
    callbackWaitsForEmptyEventLoop: false,
    functionName: "WarmBridgeApiFunction",
    functionVersion: "$LATEST",
    invokedFunctionArn:
      "arn:aws:lambda:ap-south-1:000000000000:function:WarmBridgeApiFunction",
    memoryLimitInMB: "256",
    awsRequestId: "lambda-aws-req-1",
    logGroupName: "/aws/lambda/WarmBridgeApiFunction",
    logStreamName: "2026/12/17/[$LATEST]test",
    getRemainingTimeInMillis: () => 9500,
    done: () => {},
    fail: () => {},
    succeed: () => {}
  };
}

async function invokeHandler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  const result = await handler(event, createLambdaContext(), () => {});
  if (!result) {
    throw new Error("Expected structured API Gateway v2 response");
  }
  return result;
}

describe("WarmBridge Lambda adapter (API Gateway HTTP API v2)", () => {
  it("handles GET /health without starting a local HTTP listener", async () => {
    const listenSpy = vi.spyOn(http.Server.prototype, "listen");

    try {
      const result = await invokeHandler(createHttpApiV2Event());

      expect(listenSpy).not.toHaveBeenCalled();
      expect(result.statusCode).toBe(200);
      expect(result.headers?.["content-type"]).toContain("application/json");
      expect(result.headers?.["x-request-id"]).toBeTruthy();

      const body = JSON.parse(result.body ?? "{}");
      expect(Object.keys(body)).toEqual(["data"]);
      expect(Object.keys(body.data).sort()).toEqual(["status", "timestamp"]);
      expect(body.data.status).toBe("ok");
      expect(Number.isNaN(Date.parse(body.data.timestamp))).toBe(false);
    } finally {
      listenSpy.mockRestore();
    }
  });

  it("preserves request ID propagation and restricted CORS headers", async () => {
    const allowedResult = await invokeHandler(
      createHttpApiV2Event({
        headers: {
          origin: "http://localhost:3000",
          "x-request-id": "trace-health-123"
        }
      })
    );

    expect(allowedResult.statusCode).toBe(200);
    expect(allowedResult.headers?.["x-request-id"]).toBe("trace-health-123");
    expect(allowedResult.headers?.["access-control-allow-origin"]).toBe(
      "http://localhost:3000"
    );

    const blockedResult = await invokeHandler(
      createHttpApiV2Event({
        headers: {
          origin: "https://unapproved.example.com"
        }
      })
    );

    expect(blockedResult.statusCode).toBe(200);
    expect(
      blockedResult.headers?.["access-control-allow-origin"]
    ).toBeUndefined();
  });

  it("preserves Express 404 error envelope on unknown routes", async () => {
    const result = await invokeHandler(
      createHttpApiV2Event({
        rawPath: "/does-not-exist",
        headers: {
          "x-request-id": "trace-404-test"
        }
      })
    );

    expect(result.statusCode).toBe(404);
    expect(result.headers?.["x-request-id"]).toBe("trace-404-test");
    expect(JSON.parse(result.body ?? "{}")).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Resource not found.",
        requestId: "trace-404-test"
      }
    });
  });
});
