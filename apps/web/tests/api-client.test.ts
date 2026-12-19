import assert from "node:assert/strict";
import test from "node:test";
import {
  ApiError,
  buildApiUrl,
  fetchHealthStatus
} from "../src/lib/api-client";
import { resolvePublicEnv } from "../src/lib/env";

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

test("resolvePublicEnv never falls back to localhost in production when NEXT_PUBLIC_API_BASE_URL is unset", () => {
  const prodUnconfigured = resolvePublicEnv({}, { nodeEnv: "production" });
  assert.equal(prodUnconfigured.apiBaseUrl, "");
  assert.equal(prodUnconfigured.isApiConfigured, false);

  const prodPlaceholder = resolvePublicEnv(
    { NEXT_PUBLIC_API_BASE_URL: "replace-with-api-url" },
    { nodeEnv: "production" }
  );
  assert.equal(prodPlaceholder.apiBaseUrl, "");
  assert.equal(prodPlaceholder.isApiConfigured, false);

  const prodConfigured = resolvePublicEnv(
    { NEXT_PUBLIC_API_BASE_URL: "https://api.warmbridge.test///" },
    { nodeEnv: "production" }
  );
  assert.equal(prodConfigured.apiBaseUrl, "https://api.warmbridge.test");
  assert.equal(prodConfigured.isApiConfigured, true);

  const devDefault = resolvePublicEnv({}, { nodeEnv: "development" });
  assert.equal(devDefault.apiBaseUrl, "http://localhost:4000");
  assert.equal(devDefault.isApiConfigured, true);
});

test("fetchHealthStatus fails cleanly with BACKEND_NOT_CONFIGURED without calling fetch when baseUrl is empty", async () => {
  let fetchCalled = false;
  await assert.rejects(
    () =>
      fetchHealthStatus({
        baseUrl: "",
        fetchImpl: async () => {
          fetchCalled = true;
          throw new Error("Should not call fetch when backend URL is missing");
        }
      }),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 0);
      assert.equal(error.code, "BACKEND_NOT_CONFIGURED");
      assert.match(error.message, /Backend not connected yet/);
      return true;
    }
  );
  assert.equal(fetchCalled, false);
});
