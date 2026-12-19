import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../src/lib/api-client";
import {
  claimPickupTask,
  confirmPickupHandover,
  fetchDeliveryOtpStatus,
  formatCountdownRemaining,
  formatOtpDisplay,
  generateDeliveryOtp,
  isPickupClaimExpired,
  releasePickupTask,
  requestDeliveryOtp,
  validateDeliveryOtpInput,
  verifyDeliveryOtp
} from "../src/lib/deliveries-api";

function fakeAccessJwt(sub = "vol-1"): string {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString(
    "base64url"
  );
  const body = Buffer.from(
    JSON.stringify({ sub, token_use: "access" })
  ).toString("base64url");
  return `${header}.${body}.sig`;
}

function fakeIdJwt(sub = "vol-1"): string {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString(
    "base64url"
  );
  const body = Buffer.from(
    JSON.stringify({ sub, token_use: "id" })
  ).toString("base64url");
  return `${header}.${body}.sig`;
}

test("delivery OTP & claim expiry helpers validate 6-digit codes and claim expiry safely", () => {
  assert.throws(() => validateDeliveryOtpInput(""), /6-digit/);
  assert.throws(() => validateDeliveryOtpInput("12345"), /6-digit/);
  assert.throws(() => validateDeliveryOtpInput("12345a"), /6-digit/);
  assert.equal(validateDeliveryOtpInput("482 915"), "482915");
  assert.equal(formatOtpDisplay("482915"), "482 915");

  const now = Date.parse("2026-12-18T12:00:00.000Z");
  assert.equal(
    isPickupClaimExpired(
      {
        status: "CLAIMED",
        claimExpiresAt: "2026-12-18T11:59:59.000Z"
      },
      now
    ),
    true
  );
  assert.equal(
    isPickupClaimExpired(
      {
        status: "IN_TRANSIT",
        claimExpiresAt: "2026-12-18T11:00:00.000Z"
      },
      now
    ),
    false
  );
  assert.equal(
    formatCountdownRemaining("2026-12-18T11:59:59.000Z", now),
    "Expired"
  );
  assert.equal(
    formatCountdownRemaining("2026-12-18T12:05:30.000Z", now),
    "05:30 remaining"
  );
});

test("deliveries client enforces access tokens, headers, and surfaces backend OTP errors honestly", async () => {
  await assert.rejects(
    () => claimPickupTask(fakeIdJwt(), "org-hope", "task-1"),
    /access token/i
  );

  const calls: Array<{
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }> = [];

  const mockFetch = (async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
  ) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url,
      method: init?.method,
      headers,
      body: typeof init?.body === "string" ? init.body : undefined
    });

    if (url.endsWith("/pickups/task-1/claim")) {
      return new Response(
        JSON.stringify({
          data: {
            task: {
              taskId: "task-1",
              organisationId: "org-hope",
              allocationId: "alloc-1",
              requestId: "req-1",
              centreId: "centre-1",
              shelterId: "shelter-1",
              category: "blankets",
              quantity: 5,
              volunteerId: "vol-1",
              status: "CLAIMED",
              claimedAt: "2026-12-18T10:00:00.000Z",
              claimExpiresAt: "2026-12-18T12:00:00.000Z",
              createdAt: "2026-12-18T09:00:00.000Z",
              updatedAt: "2026-12-18T10:00:00.000Z"
            }
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (url.endsWith("/pickups/task-1/confirm-handover")) {
      return new Response(
        JSON.stringify({
          data: {
            task: {
              taskId: "task-1",
              organisationId: "org-hope",
              allocationId: "alloc-1",
              requestId: "req-1",
              centreId: "centre-1",
              shelterId: "shelter-1",
              category: "blankets",
              quantity: 5,
              volunteerId: "vol-1",
              status: "IN_TRANSIT",
              createdAt: "2026-12-18T09:00:00.000Z",
              updatedAt: "2026-12-18T10:15:00.000Z"
            },
            allocation: {
              allocationId: "alloc-1",
              status: "PICKUP_IN_PROGRESS"
            },
            balance: {
              available: 5,
              reserved: 0,
              inTransit: 5,
              delivered: 0,
              writtenOff: 0,
              acceptedTotal: 10,
              version: 2
            }
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (url.endsWith("/deliveries/task-1/request-otp")) {
      return new Response(
        JSON.stringify({
          data: {
            taskId: "task-1",
            status: "REQUESTED",
            requestedBy: "vol-1",
            requestedAt: "2026-12-18T10:20:00.000Z"
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (url.endsWith("/deliveries/task-1/generate-otp")) {
      return new Response(
        JSON.stringify({
          data: {
            taskId: "task-1",
            code: "482915",
            expiresAt: "2026-12-18T10:30:00.000Z",
            regenerated: false
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (url.endsWith("/deliveries/task-1/otp-status")) {
      return new Response(
        JSON.stringify({
          data: {
            taskId: "task-1",
            otpStatus: "ACTIVE",
            requestedBy: "vol-1",
            requestedAt: "2026-12-18T10:20:00.000Z",
            issuedAt: "2026-12-18T10:21:00.000Z",
            expiresAt: "2026-12-18T10:30:00.000Z",
            attemptCount: 0,
            maxAttempts: 5
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (url.endsWith("/deliveries/task-1/verify")) {
      return new Response(
        JSON.stringify({
          error: {
            code: "OTP_LOCKED",
            message: "Maximum 5 verification attempts exceeded.",
            requestId: "req-otp-lock"
          }
        }),
        { status: 429, headers: { "content-type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        data: {
          task: {
            taskId: "task-1",
            status: "AVAILABLE"
          }
        }
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  }) as typeof fetch;

  const claimed = await claimPickupTask(
    fakeAccessJwt("vol-1"),
    "org-hope",
    "task-1",
    "key-claim",
    { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
  );
  assert.equal(claimed.status, "CLAIMED");

  const ho = await confirmPickupHandover(
    fakeAccessJwt("cm-1"),
    "org-hope",
    "task-1",
    "Loaded safely",
    "key-ho",
    { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
  );
  assert.equal(ho.task.status, "IN_TRANSIT");
  assert.equal(ho.balance.inTransit, 5);

  const otpReq = await requestDeliveryOtp(
    fakeAccessJwt("vol-1"),
    "org-hope",
    "task-1",
    "key-otp-req",
    { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
  );
  assert.equal(otpReq.status, "REQUESTED");

  const otpGen = await generateDeliveryOtp(
    fakeAccessJwt("sm-1"),
    "org-hope",
    "task-1",
    false,
    "key-otp-gen",
    { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
  );
  assert.equal(otpGen.code, "482915");

  const otpStat = await fetchDeliveryOtpStatus(
    fakeAccessJwt("vol-1"),
    "org-hope",
    "task-1",
    { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
  );
  assert.equal(otpStat.otpStatus, "ACTIVE");

  await assert.rejects(
    () =>
      verifyDeliveryOtp(
        fakeAccessJwt("vol-1"),
        "org-hope",
        "task-1",
        "000000",
        "key-ver",
        { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
      ),
    (err: unknown) =>
      err instanceof ApiError && err.status === 429 && err.code === "OTP_LOCKED"
  );

  await releasePickupTask(
    fakeAccessJwt("vol-1"),
    "org-hope",
    "task-1",
    "Changed plans",
    "key-rel",
    { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
  );

  assert.equal(calls.length, 7);
  assert.equal(calls[2].headers?.["X-Organisation-Id"], "org-hope");
  assert.equal(calls[2].headers?.["Idempotency-Key"], "key-otp-req");
});
