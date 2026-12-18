import assert from "node:assert/strict";
import test from "node:test";
import {
  ApiError,
  buildApiUrl,
  fetchHealthStatus
} from "../src/lib/api-client";

test("buildApiUrl normalizes trailing slashes and missing leading path slashes", () => {
  assert.equal(
    buildApiUrl("/health", "http://localhost:4000/"),
    "http://localhost:4000/health"
  );
  assert.equal(
    buildApiUrl("health", "https://api.example.com///"),
    "https://api.example.com/health"
  );
});

test("fetchHealthStatus returns parsed health payload when API responds 200 ok", async () => {
  const mockTimestamp = "2026-12-18T07:00:00.000Z";
  let capturedInit: RequestInit | undefined;

  const result = await fetchHealthStatus({
    baseUrl: "http://localhost:4000",
    fetchImpl: async (_input, init) => {
      capturedInit = init;
      return new Response(
        JSON.stringify({
          data: {
            status: "ok",
            timestamp: mockTimestamp
          }
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-request-id": "req-health-1"
          }
        }
      );
    }
  });

  assert.equal(capturedInit?.cache, "no-store");
  assert.equal(result.requestId, "req-health-1");
  assert.deepEqual(result.data, {
    status: "ok",
    timestamp: mockTimestamp
  });
});

test("fetchHealthStatus throws structured ApiError on API error envelope", async () => {
  await assert.rejects(
    () =>
      fetchHealthStatus({
        baseUrl: "http://localhost:4000",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              error: {
                code: "INTERNAL_ERROR",
                message: "Service unavailable",
                requestId: "req-err-503"
              }
            }),
            {
              status: 503,
              headers: { "content-type": "application/json" }
            }
          )
      }),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 503);
      assert.equal(error.code, "INTERNAL_ERROR");
      assert.equal(error.message, "Service unavailable");
      assert.equal(error.requestId, "req-err-503");
      return true;
    }
  );
});

test("fetchHealthStatus surfaces NETWORK_ERROR when backend is unreachable", async () => {
  await assert.rejects(
    () =>
      fetchHealthStatus({
        baseUrl: "http://localhost:4000",
        fetchImpl: async () => {
          throw new TypeError("fetch failed");
        }
      }),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 0);
      assert.equal(error.code, "NETWORK_ERROR");
      assert.match(error.message, /Unable to reach backend API/);
      return true;
    }
  );
});

test("fetchHealthStatus rejects malformed /health payloads instead of returning fake success", async () => {
  await assert.rejects(
    () =>
      fetchHealthStatus({
        baseUrl: "http://localhost:4000",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              data: {
                status: "degraded",
                timestamp: "not-a-date"
              }
            }),
            {
              status: 200,
              headers: { "content-type": "application/json" }
            }
          )
      }),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, "INVALID_RESPONSE");
      return true;
    }
  );
});
