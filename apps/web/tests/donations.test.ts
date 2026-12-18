import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../src/lib/api-client";
import {
  cancelBlanketPledge,
  createBlanketPledge,
  fetchApprovedPublicCentres,
  fetchCentreDonations,
  fetchInventoryBalances,
  inspectAndReceiveDonation,
  isAccountingInvariantValid,
  recordWalkInDonation,
  validateBlanketPledgeInput,
  validateInspectionQuantities
} from "../src/lib/donations-api";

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

test("validateBlanketPledgeInput and validateInspectionQuantities enforce blankets-only and reconciliation rules", () => {
  assert.match(
    validateBlanketPledgeInput({
      organisationId: "org-1",
      centreId: "centre-1",
      category: "coats",
      pledgedQty: 5
    }) ?? "",
    /blankets only/i
  );
  assert.match(
    validateBlanketPledgeInput({
      organisationId: "org-1",
      centreId: "centre-1",
      category: "blankets",
      pledgedQty: 0
    }) ?? "",
    /between 1 and 10,000/i
  );
  assert.equal(
    validateBlanketPledgeInput({
      organisationId: "org-1",
      centreId: "centre-1",
      category: "blankets",
      pledgedQty: 10
    }),
    null
  );

  assert.match(
    validateInspectionQuantities({
      receivedQty: 10,
      acceptedQty: 9,
      rejectedQty: 0
    }) ?? "",
    /must equal Received/i
  );
  assert.equal(
    validateInspectionQuantities({
      receivedQty: 10,
      acceptedQty: 9,
      rejectedQty: 1
    }),
    null
  );

  assert.equal(
    isAccountingInvariantValid({
      organisationId: "org-1",
      centreId: "centre-1",
      category: "blankets",
      available: 4,
      reserved: 5,
      inTransit: 0,
      delivered: 0,
      writtenOff: 0,
      acceptedTotal: 9,
      version: 2,
      updatedAt: "2026-12-18T00:00:00.000Z"
    }),
    true
  );
  assert.equal(
    isAccountingInvariantValid({
      organisationId: "org-1",
      centreId: "centre-1",
      category: "blankets",
      available: 9,
      reserved: 1,
      inTransit: 0,
      delivered: 0,
      writtenOff: 0,
      acceptedTotal: 9,
      version: 2,
      updatedAt: "2026-12-18T00:00:00.000Z"
    }),
    false
  );
});

test("donation client sends access tokens, X-Organisation-Id, and Idempotency-Key and rejects ID tokens", async () => {
  await assert.rejects(
    () =>
      createBlanketPledge(fakeIdJwt(), {
        organisationId: "org-1",
        centreId: "centre-1",
        category: "blankets",
        pledgedQty: 5
      }),
    (err: unknown) => err instanceof ApiError && err.status === 401
  );

  const calls: Array<{ url: string; method?: string; headers: Headers }> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method,
      headers: new Headers(init?.headers)
    });

    const url = String(input);
    if (url.endsWith("/public/centres?limit=100")) {
      return new Response(
        JSON.stringify({
          data: {
            items: [
              {
                centreId: "centre-1",
                organisationId: "org-1",
                organisationName: "Hope Foundation",
                name: "Central Hub",
                address: "140 Oak St",
                city: "Mumbai",
                status: "ACTIVE"
              }
            ]
          }
        }),
        { status: 200 }
      );
    }

    if (url.endsWith("/inventory?category=blankets&centreId=centre-1")) {
      return new Response(JSON.stringify({ data: { items: [] } }), {
        status: 200
      });
    }

    return new Response(
      JSON.stringify({
        data: {
          donation: {
            donationId: "don-1",
            organisationId: "org-1",
            centreId: "centre-1",
            source: "PLEDGE",
            category: "blankets",
            pledgedQty: 10,
            status: "PLEDGED",
            createdAt: "2026-12-18T00:00:00.000Z",
            updatedAt: "2026-12-18T00:00:00.000Z"
          },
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
            updatedAt: "2026-12-18T00:00:00.000Z"
          }
        }
      }),
      { status: 200 }
    );
  };

  const token = fakeAccessJwt();
  const centres = await fetchApprovedPublicCentres({
    baseUrl: "http://api.test",
    fetchImpl: mockFetch
  });
  assert.equal(centres.length, 1);

  await createBlanketPledge(
    token,
    {
      organisationId: "org-1",
      centreId: "centre-1",
      category: "blankets",
      pledgedQty: 10
    },
    "idem-pledge-1",
    { baseUrl: "http://api.test", fetchImpl: mockFetch }
  );
  await cancelBlanketPledge(token, "don-1", "Schedule change", "idem-cancel-1", {
    baseUrl: "http://api.test",
    fetchImpl: mockFetch
  });
  await recordWalkInDonation(
    token,
    "org-1",
    "centre-1",
    {
      category: "blankets",
      receivedQty: 4,
      acceptedQty: 4,
      rejectedQty: 0,
      donorNote: "Clean folded blankets"
    },
    "idem-walkin-1",
    { baseUrl: "http://api.test", fetchImpl: mockFetch }
  );
  await inspectAndReceiveDonation(
    token,
    "org-1",
    "don-1",
    { receivedQty: 10, acceptedQty: 9, rejectedQty: 1 },
    "idem-inspect-1",
    { baseUrl: "http://api.test", fetchImpl: mockFetch }
  );
  await fetchInventoryBalances(token, "org-1", "centre-1", {
    baseUrl: "http://api.test",
    fetchImpl: mockFetch
  });

  assert.equal(calls[1]?.headers.get("Idempotency-Key"), "idem-pledge-1");
  assert.equal(calls[2]?.headers.get("Idempotency-Key"), "idem-cancel-1");
  assert.equal(calls[3]?.headers.get("X-Organisation-Id"), "org-1");
  assert.equal(calls[3]?.headers.get("Idempotency-Key"), "idem-walkin-1");
  assert.equal(calls[4]?.headers.get("X-Organisation-Id"), "org-1");
  assert.equal(calls[4]?.headers.get("Idempotency-Key"), "idem-inspect-1");
  assert.equal(calls[5]?.headers.get("X-Organisation-Id"), "org-1");
});

test("donation client surfaces API conflicts and unavailable backend NETWORK_ERROR without fake success", async () => {
  const token = fakeAccessJwt();

  await assert.rejects(
    () =>
      fetchCentreDonations(
        token,
        "org-1",
        { centreId: "centre-1" },
        {
          baseUrl: "http://api.test",
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                error: {
                  code: "FORBIDDEN",
                  message: "Cross-centre access denied.",
                  requestId: "req-1"
                }
              }),
              { status: 403 }
            )
        }
      ),
    (err: unknown) =>
      err instanceof ApiError && err.code === "FORBIDDEN" && err.status === 403
  );

  await assert.rejects(
    () =>
      fetchApprovedPublicCentres({
        baseUrl: "http://api.test",
        fetchImpl: async () => {
          throw new TypeError("Failed to fetch");
        }
      }),
    (err: unknown) => err instanceof ApiError && err.code === "NETWORK_ERROR"
  );
});
