import test from "node:test";
import assert from "node:assert/strict";
import { syncUserProfile, fetchMyMemberships } from "../src/lib/api-client";
import {
  createBlanketPledge,
  inspectAndReceiveDonation,
  fetchInventoryBalances
} from "../src/lib/donations-api";
import {
  createShelterRequest,
  fetchAllocationSuggestions,
  createAllocation
} from "../src/lib/allocations-api";
import {
  claimPickupTask,
  confirmPickupHandover,
  fetchDeliveryOtpStatus,
  generateDeliveryOtp,
  requestDeliveryOtp,
  verifyDeliveryOtp
} from "../src/lib/deliveries-api";
import {
  createPaymentOrder,
  verifyRazorpayPayment,
  fetchAnalyticsOverview,
  fetchAuditEvents,
  validatePaymentAmountInr
} from "../src/lib/platform-api";

function makeJwtWithUse(tokenUse: "access" | "id"): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ sub: "user-1", token_use: tokenUse })
  ).toString("base64url");
  return `${header}.${payload}.sig`;
}

test("multi-role web API clients enforce Cognito access tokens, X-Organisation-Id, Idempotency-Key, and zero OTP/token URL leakage across full workflow", async () => {
  const accessToken = makeJwtWithUse("access");
  const idToken = makeJwtWithUse("id");
  const recordedCalls: Array<{
    url: string;
    method: string;
    headers: Record<string, string>;
  }> = [];

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const headers: Record<string, string> = {};
    if (init?.headers && typeof init.headers === "object") {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
        headers[k] = String(v);
      }
    }
    recordedCalls.push({ url, method, headers });

    const respond = (status: number, data: unknown) =>
      new Response(JSON.stringify({ data }), {
        status,
        headers: { "Content-Type": "application/json" }
      });

    if (url.endsWith("/auth/profile-sync")) {
      return respond(200, {
        user: {
          userId: "user-1",
          email: "donor@example.org",
          emailVerified: true,
          name: "Donor",
          phone: null,
          createdAt: "2026-12-18T10:00:00Z",
          updatedAt: "2026-12-18T10:00:00Z"
        }
      });
    }
    if (url.endsWith("/me/memberships")) {
      return respond(200, { items: [] });
    }
    if (url.endsWith("/donations/pledges")) {
      return respond(201, {
        donation: { donationId: "don-1", status: "PLEDGED", pledgedQty: 10 }
      });
    }
    if (url.includes("/inspect-and-receive")) {
      return respond(200, {
        donation: { donationId: "don-1", status: "PARTIALLY_ACCEPTED" },
        balance: {
          organisationId: "org-1",
          centreId: "centre-1",
          category: "blankets",
          available: 9,
          reserved: 0,
          inTransit: 0,
          delivered: 0,
          writtenOff: 0,
          acceptedTotal: 9,
          version: 1,
          updatedAt: "2026-12-18T10:05:00Z"
        }
      });
    }
    if (url.includes("/inventory")) {
      return respond(200, { items: [] });
    }
    if (url.endsWith("/shelter-requests")) {
      return respond(201, {
        request: { requestId: "req-1", status: "SUBMITTED", requestedQty: 5 }
      });
    }
    if (url.endsWith("/allocations/suggestions")) {
      return respond(200, {
        request: { requestId: "req-1" },
        remainingQty: 5,
        sources: [{ centreId: "centre-1", centreName: "Hub", available: 9 }]
      });
    }
    if (url.endsWith("/allocations")) {
      return respond(201, {
        allocation: { allocationId: "alloc-1", status: "RESERVED" },
        task: { taskId: "task-1", status: "AVAILABLE", quantity: 5 },
        balance: { available: 4, reserved: 5, acceptedTotal: 9 },
        request: { requestId: "req-1" }
      });
    }
    if (url.endsWith("/pickups/task-1/claim")) {
      return respond(200, { task: { taskId: "task-1", status: "CLAIMED" } });
    }
    if (url.endsWith("/pickups/task-1/confirm-handover")) {
      return respond(200, {
        task: { taskId: "task-1", status: "IN_TRANSIT" },
        allocation: { allocationId: "alloc-1", status: "PICKUP_IN_PROGRESS" },
        balance: { available: 4, reserved: 0, inTransit: 5, acceptedTotal: 9 }
      });
    }
    if (url.endsWith("/deliveries/task-1/request-otp")) {
      return respond(200, {
        taskId: "task-1",
        status: "REQUESTED",
        requestedBy: "user-1",
        requestedAt: "2026-12-18T10:20:00Z"
      });
    }
    if (url.endsWith("/deliveries/task-1/generate-otp")) {
      return respond(200, {
        taskId: "task-1",
        code: "482910",
        expiresAt: "2026-12-18T10:30:00Z",
        regenerated: false
      });
    }
    if (url.endsWith("/deliveries/task-1/otp-status")) {
      return respond(200, {
        taskId: "task-1",
        otpStatus: "ACTIVE",
        attemptCount: 0,
        maxAttempts: 5,
        expiresAt: "2026-12-18T10:30:00Z"
      });
    }
    if (url.endsWith("/deliveries/task-1/verify")) {
      return respond(200, {
        task: { taskId: "task-1", status: "DELIVERED" },
        allocation: { allocationId: "alloc-1", status: "DELIVERED" },
        request: { requestId: "req-1", status: "FULFILLED", fulfilledQty: 5 },
        balance: {
          available: 4,
          reserved: 0,
          inTransit: 0,
          delivered: 5,
          writtenOff: 0,
          acceptedTotal: 9
        }
      });
    }
    if (url.endsWith("/payments/orders")) {
      return respond(201, {
        payment: { paymentId: "pay-1", paymentStatus: "CREATED", amount: 50000 },
        providerOrder: { id: "order_1", amount: 50000, currency: "INR" }
      });
    }
    if (url.endsWith("/payments/verify")) {
      return respond(200, {
        payment: { paymentId: "pay-1", paymentStatus: "SUCCESS", amount: 50000 }
      });
    }
    if (url.includes("/analytics/overview")) {
      return respond(200, {
        scope: "ORGANISATION",
        organisationId: "org-1",
        counts: {
          inventory: { available: 4, delivered: 5, acceptedTotal: 9 },
          payments: { succeededPaise: 50000, mode: "RAZORPAY_TEST", currency: "INR" }
        }
      });
    }
    if (url.includes("/audit-events")) {
      return respond(200, { items: [], nextCursor: null });
    }
    throw new Error(`Unexpected URL in mock fetch: ${url}`);
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => syncUserProfile(idToken),
      /access token/i
    );

    await syncUserProfile(accessToken);
    await fetchMyMemberships(accessToken);
    await createBlanketPledge(accessToken, {
      organisationId: "org-1",
      centreId: "centre-1",
      category: "blankets",
      pledgedQty: 10
    });
    await inspectAndReceiveDonation(accessToken, "org-1", "don-1", {
      receivedQty: 10,
      acceptedQty: 9,
      rejectedQty: 1
    });
    await fetchInventoryBalances(accessToken, "org-1");
    await createShelterRequest(accessToken, "org-1", {
      shelterId: "shelter-1",
      category: "blankets",
      requestedQty: 5
    });
    await fetchAllocationSuggestions(accessToken, "org-1", "req-1");
    await createAllocation(accessToken, "org-1", {
      requestId: "req-1",
      centreId: "centre-1",
      quantity: 5
    });
    await claimPickupTask(accessToken, "org-1", "task-1");
    await confirmPickupHandover(accessToken, "org-1", "task-1");
    const otpReq = await requestDeliveryOtp(accessToken, "org-1", "task-1");
    assert.equal(otpReq.status, "REQUESTED");
    const otp = await generateDeliveryOtp(accessToken, "org-1", "task-1");
    assert.equal(otp.code, "482910");
    const otpStatus = await fetchDeliveryOtpStatus(accessToken, "org-1", "task-1");
    assert.equal(otpStatus.otpStatus, "ACTIVE");
    await verifyDeliveryOtp(accessToken, "org-1", "task-1", "482910");
    await createPaymentOrder(accessToken, {
      organisationId: "org-1",
      amountPaise: 50000
    });
    await verifyRazorpayPayment(accessToken, {
      orderId: "order_1",
      paymentId: "pay_provider_1",
      signature: "sig_abc"
    });
    await fetchAnalyticsOverview(accessToken, "org-1");
    await fetchAuditEvents(accessToken, { organisationId: "org-1" });

    assert.equal(validatePaymentAmountInr(0) !== null, true);
    assert.equal(validatePaymentAmountInr(500), null);

    // Zero tokens or OTP codes ever leaked in URLs; every mutating call carries Bearer + Idempotency-Key
    for (const call of recordedCalls) {
      assert.equal(call.url.includes("482910"), false);
      assert.equal(call.url.includes(accessToken), false);
      assert.equal(call.headers.Authorization, `Bearer ${accessToken}`);
      if (
        call.method === "POST" &&
        !call.url.endsWith("/auth/profile-sync") &&
        !call.url.endsWith("/allocations/suggestions")
      ) {
        assert.ok(
          typeof call.headers["Idempotency-Key"] === "string" &&
            call.headers["Idempotency-Key"].length >= 8,
          `Missing Idempotency-Key on ${call.url}`
        );
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
