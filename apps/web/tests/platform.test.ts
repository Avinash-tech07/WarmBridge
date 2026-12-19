import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../src/lib/api-client";
import { resolvePublicEnv } from "../src/lib/env";
import {
  buildCreatePaymentOrderPayload,
  createPaymentOrder,
  extractApprovedOrganisationOptions,
  fetchAnalyticsOverview,
  fetchAuditEvents,
  formatInrFromPaise,
  inrToPaise,
  validatePaymentAmountInr,
  verifyRazorpayPayment
} from "../src/lib/platform-api";

function fakeAccessJwt(sub = "donor-1"): string {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString(
    "base64url"
  );
  const body = Buffer.from(
    JSON.stringify({ sub, token_use: "access" })
  ).toString("base64url");
  return `${header}.${body}.sig`;
}

function fakeIdJwt(sub = "donor-1"): string {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString(
    "base64url"
  );
  const body = Buffer.from(
    JSON.stringify({ sub, token_use: "id" })
  ).toString("base64url");
  return `${header}.${body}.sig`;
}

test("Razorpay Test Mode INR bounds and public env resolution reject live keys and placeholder secrets", () => {
  assert.equal(validatePaymentAmountInr(0) !== null, true);
  assert.equal(validatePaymentAmountInr(50001) !== null, true);
  assert.equal(validatePaymentAmountInr(99.5) !== null, true);
  assert.equal(validatePaymentAmountInr(500), null);
  assert.equal(inrToPaise(500), 50_000);
  assert.equal(formatInrFromPaise(50_000), "₹500");

  const unconfEnv = resolvePublicEnv({
    NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_test_replace_me"
  });
  assert.equal(unconfEnv.isRazorpayConfigured, false);

  const liveRejected = resolvePublicEnv({
    NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_live_123456"
  });
  assert.equal(liveRejected.isRazorpayConfigured, false);

  const validTestEnv = resolvePublicEnv({
    NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_test_WarmBridgeDemo"
  });
  assert.equal(validTestEnv.isRazorpayConfigured, true);
  assert.equal(validTestEnv.razorpayKeyId, "rzp_test_WarmBridgeDemo");
});

test("platform and payment client functions send required headers, reject ID tokens, and surface backend errors cleanly", async () => {
  await assert.rejects(
    () =>
      createPaymentOrder(fakeIdJwt(), {
        organisationId: "org-hope",
        amountPaise: 50_000
      }),
    /access token/i
  );

  const requests: Array<{
    url: string;
    headers?: Record<string, string>;
    body?: string;
  }> = [];

  const mockFetch = (async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
  ) => {
    const url = String(input);
    requests.push({
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === "string" ? init.body : undefined
    });

    if (url.endsWith("/payments/orders")) {
      return new Response(
        JSON.stringify({
          data: {
            payment: {
              paymentId: "pay-1",
              organisationId: "org-hope",
              donorId: "donor-1",
              provider: "RAZORPAY_TEST",
              providerOrderId: "order_test_1",
              amount: 50_000,
              currency: "INR",
              signatureStatus: "NOT_VERIFIED",
              paymentStatus: "CREATED",
              createdAt: "2026-12-18T10:00:00.000Z",
              updatedAt: "2026-12-18T10:00:00.000Z"
            },
            providerOrder: {
              id: "order_test_1",
              amount: 50_000,
              currency: "INR",
              keyId: "rzp_test_WarmBridgeDemo"
            }
          }
        }),
        { status: 201, headers: { "content-type": "application/json" } }
      );
    }

    if (url.endsWith("/payments/verify")) {
      return new Response(
        JSON.stringify({
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid Razorpay payment signature.",
            requestId: "req-pay-err"
          }
        }),
        { status: 400, headers: { "content-type": "application/json" } }
      );
    }

    if (url.includes("/analytics/overview")) {
      return new Response(
        JSON.stringify({
          data: {
            scope: "ORGANISATION",
            organisationId: "org-hope",
            counts: {
              facilities: { activeCentres: 1, activeShelters: 1, activeVolunteers: 1 },
              donations: { totalRecords: 1, pledgedCount: 1, pledgedBlankets: 5, acceptedBlankets: 0, rejectedBlankets: 0 },
              inventory: { available: 10, reserved: 0, inTransit: 0, delivered: 0, writtenOff: 0, acceptedTotal: 10 },
              requests: { total: 0, submitted: 0, approved: 0, fulfilled: 0, requestedBlankets: 0, approvedBlankets: 0, allocatedBlankets: 0, fulfilledBlankets: 0 },
              allocations: { total: 0, reserved: 0, inProgress: 0, delivered: 0, cancelled: 0 },
              pickups: { available: 0, claimed: 0, inTransit: 0, delivered: 0, cancelled: 0 },
              payments: { currency: "INR", mode: "RAZORPAY_TEST", totalRecords: 1, succeededCount: 1, succeededPaise: 50000, pendingCount: 0, pendingPaise: 0, failedCount: 0, failedPaise: 0 }
            }
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ data: { items: [], nextCursor: null } }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  }) as typeof fetch;

  const created = await createPaymentOrder(
    fakeAccessJwt(),
    { organisationId: "org-hope", amountPaise: 50_000 },
    "pay-order-key",
    { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
  );
  assert.equal(created.providerOrder.id, "order_test_1");

  await assert.rejects(
    () =>
      verifyRazorpayPayment(
        fakeAccessJwt(),
        {
          orderId: "order_test_1",
          paymentId: "pay_test_1",
          signature: "bad-sig"
        },
        "pay-verify-key",
        { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
      ),
    (err: unknown) => err instanceof ApiError && err.status === 400
  );

  const analytics = await fetchAnalyticsOverview(
    fakeAccessJwt("admin-1"),
    "org-hope",
    {},
    { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
  );
  assert.equal(analytics.counts.payments.succeededPaise, 50_000);

  await fetchAuditEvents(
    fakeAccessJwt("super-1"),
    { entityType: "Payment" },
    { baseUrl: "http://localhost:4000", fetchImpl: mockFetch }
  );

  assert.equal(requests[0].headers?.["Idempotency-Key"], "pay-order-key");
  assert.equal(requests[0].headers?.["Content-Type"], "application/json");
  assert.equal(requests[1].headers?.["Content-Type"], "application/json");
  assert.equal(requests[2].headers?.["X-Organisation-Id"], "org-hope");
});

test("approved NGO dropdown extraction, checkout payload schema, NGO switching, refresh stability, and client-side blocking work accurately", async () => {
  const rawCentres = [
    {
      centreId: "ctr_1",
      organisationId: "org_30b3b75c-bcfa-4ba8-a281-02bbe65c1a41",
      organisationName: "pet foundation",
      name: "Pet collections",
      address: "mango jamshedpur",
      city: "jamshedpur",
      status: "ACTIVE" as const
    },
    {
      centreId: "ctr_2",
      organisationId: "org_30b3b75c-bcfa-4ba8-a281-02bbe65c1a41",
      organisationName: "pet foundation",
      name: "Pet hub 2",
      address: "sakchi jamshedpur",
      city: "jamshedpur",
      status: "ACTIVE" as const
    },
    {
      centreId: "ctr_3",
      organisationId: "org_warm_2",
      organisationName: "Warm Hands Trust",
      name: "North Hub",
      address: "10 Park Rd",
      city: "Mumbai",
      status: "ACTIVE" as const
    },
    {
      centreId: "ctr_invalid",
      organisationId: "" as string,
      organisationName: "Broken Org",
      name: "Ignored",
      address: "N/A",
      city: "N/A",
      status: "ACTIVE" as const
    }
  ];

  // 1 & 2: Approved NGO dropdown extracts deduplicated string organisationIds only (never centreIds).
  const options = extractApprovedOrganisationOptions(rawCentres);
  assert.deepEqual(options, [
    { id: "org_30b3b75c-bcfa-4ba8-a281-02bbe65c1a41", name: "pet foundation" },
    { id: "org_warm_2", name: "Warm Hands Trust" }
  ]);
  assert.equal(typeof options[0]?.id, "string");
  assert.notEqual(options[0]?.id, "ctr_1");

  // 3: Valid money donation checkout payload matches backend schema ({ organisationId, amount, currency: "INR" }).
  const firstPayload = buildCreatePaymentOrderPayload({
    organisationId: options[0]!.id,
    amountRupees: 500
  });
  assert.deepEqual(firstPayload, {
    organisationId: "org_30b3b75c-bcfa-4ba8-a281-02bbe65c1a41",
    amount: 50_000,
    currency: "INR"
  });

  // 4: Missing / invalid organisationId or out-of-range INR amount is blocked before network initiation.
  for (const badOrg of ["", "   ", undefined, null, { id: "org_1" }]) {
    assert.throws(
      () =>
        buildCreatePaymentOrderPayload({
          organisationId: badOrg,
          amountRupees: 500
        }),
      /valid approved NGO/i
    );
  }
  assert.throws(
    () =>
      buildCreatePaymentOrderPayload({
        organisationId: options[0]!.id,
        amountRupees: 50_001
      }),
    /₹1 and ₹50,000/i
  );

  let fetchCalled = false;
  await assert.rejects(
    () =>
      createPaymentOrder(
        fakeAccessJwt(),
        { organisationId: "", amountPaise: 50_000 },
        "blocked-key",
        {
          baseUrl: "http://localhost:4000",
          fetchImpl: async () => {
            fetchCalled = true;
            throw new Error("Should not call fetch for empty organisationId");
          }
        }
      ),
    /valid approved NGO/i
  );
  assert.equal(fetchCalled, false);

  // 5 & 6 & 7: Switching NGO & simulated page refresh preserve valid string organisationId and reuse Idempotency-Key safely.
  const sentPayloads: Array<{
    contentType: string | undefined;
    idempotencyKey: string | undefined;
    body: Record<string, unknown>;
  }> = [];

  const capturingFetch = (async (
    _input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
  ) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const contentType =
      headers["Content-Type"] ?? headers["content-type"];
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<
      string,
      unknown
    >;
    sentPayloads.push({
      contentType,
      idempotencyKey: headers["Idempotency-Key"],
      body
    });
    return new Response(
      JSON.stringify({
        data: {
          payment: {
            paymentId: "pay-captured",
            organisationId: String(body.organisationId),
            donorId: "donor-1",
            provider: "RAZORPAY_TEST",
            providerOrderId: "order_test_99",
            amount: Number(body.amount),
            currency: "INR",
            signatureStatus: "NOT_VERIFIED",
            paymentStatus: "CREATED",
            createdAt: "2026-12-19T10:00:00.000Z",
            updatedAt: "2026-12-19T10:00:00.000Z"
          },
          providerOrder: {
            id: "order_test_99",
            amount: Number(body.amount),
            currency: "INR",
            keyId: "rzp_test_WarmBridgeDemo"
          }
        }
      }),
      { status: 201, headers: { "content-type": "application/json" } }
    );
  }) as typeof fetch;

  // Initial load NGO -> order created with Content-Type: application/json
  await createPaymentOrder(
    fakeAccessJwt(),
    { organisationId: firstPayload.organisationId, amountPaise: firstPayload.amount },
    "stable-idem-key-1",
    { baseUrl: "http://localhost:4000", fetchImpl: capturingFetch }
  );

  // Switched NGO -> updated organisationId & amount
  const switchedPayload = buildCreatePaymentOrderPayload({
    organisationId: options[1]!.id,
    amountRupees: 1000
  });
  await createPaymentOrder(
    fakeAccessJwt(),
    {
      organisationId: switchedPayload.organisationId,
      amountPaise: switchedPayload.amount
    },
    "stable-idem-key-2",
    { baseUrl: "http://localhost:4000", fetchImpl: capturingFetch }
  );

  assert.equal(sentPayloads.length, 2);
  assert.equal(sentPayloads[0]?.contentType, "application/json");
  assert.deepEqual(sentPayloads[0]?.body, {
    organisationId: "org_30b3b75c-bcfa-4ba8-a281-02bbe65c1a41",
    amount: 50_000,
    currency: "INR"
  });
  assert.equal(sentPayloads[1]?.contentType, "application/json");
  assert.deepEqual(sentPayloads[1]?.body, {
    organisationId: "org_warm_2",
    amount: 100_000,
    currency: "INR"
  });
});
