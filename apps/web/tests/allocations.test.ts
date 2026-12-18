import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../src/lib/api-client";
import {
  cancelAllocation,
  cancelShelterRequest,
  createAllocation,
  createShelterRequest,
  fetchAllocationSuggestions,
  reviewShelterRequest,
  validateAllocationQuantity,
  validateReviewDecisionInput,
  validateShelterRequestInput
} from "../src/lib/allocations-api";

function fakeAccessJwt(sub = "user-1"): string {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString(
    "base64url"
  );
  const body = Buffer.from(
    JSON.stringify({ sub, token_use: "access" })
  ).toString("base64url");
  return `${header}.${body}.sig`;
}

function fakeIdJwt(sub = "user-1"): string {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString(
    "base64url"
  );
  const body = Buffer.from(
    JSON.stringify({ sub, token_use: "id" })
  ).toString("base64url");
  return `${header}.${body}.sig`;
}

test("shelter request, review, and allocation validators enforce MVP bounds and safety checks", () => {
  assert.match(
    validateShelterRequestInput({
      shelterId: "shelter-1",
      category: "coats",
      requestedQty: 5
    }) ?? "",
    /blankets requests only/i
  );
  assert.match(
    validateShelterRequestInput({
      shelterId: "shelter-1",
      category: "blankets",
      requestedQty: 0
    }) ?? "",
    /between 1 and 10,000/i
  );
  assert.equal(
    validateShelterRequestInput({
      shelterId: "shelter-1",
      category: "blankets",
      requestedQty: 5
    }),
    null
  );

  assert.match(
    validateReviewDecisionInput({
      decision: "REJECT",
      requestedQty: 5,
      reason: "   "
    }) ?? "",
    /clear reason/i
  );
  assert.match(
    validateReviewDecisionInput({
      decision: "PARTIALLY_APPROVE",
      requestedQty: 5,
      approvedQty: 5
    }) ?? "",
    /must be between 1 and 4/i
  );
  assert.equal(
    validateReviewDecisionInput({
      decision: "PARTIALLY_APPROVE",
      requestedQty: 5,
      approvedQty: 3
    }),
    null
  );

  assert.match(
    validateAllocationQuantity({
      quantity: 6,
      remainingDemand: 5,
      centreAvailable: 9
    }) ?? "",
    /exceeds remaining approved/i
  );
  assert.match(
    validateAllocationQuantity({
      quantity: 5,
      remainingDemand: 8,
      centreAvailable: 4
    }) ?? "",
    /exceeds available blankets/i
  );
  assert.equal(
    validateAllocationQuantity({
      quantity: 5,
      remainingDemand: 5,
      centreAvailable: 9
    }),
    null
  );
});

test("allocations client enforces access tokens, X-Organisation-Id, Idempotency-Key, and propagates 409 conflicts", async () => {
  await assert.rejects(
    () =>
      createShelterRequest(fakeIdJwt(), "org-1", {
        shelterId: "shelter-1",
        category: "blankets",
        requestedQty: 5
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
    if (url.endsWith("/allocations/suggestions")) {
      return new Response(
        JSON.stringify({
          data: {
            request: {
              requestId: "req-1",
              organisationId: "org-1",
              shelterId: "shelter-1",
              category: "blankets",
              requestedQty: 5,
              approvedQty: 5,
              allocatedQty: 0,
              fulfilledQty: 0,
              status: "APPROVED",
              requestedBy: "sm-1",
              createdAt: "2026-12-18T00:00:00.000Z",
              updatedAt: "2026-12-18T00:00:00.000Z"
            },
            remainingQty: 5,
            sources: [
              {
                centreId: "centre-1",
                centreName: "Central Hub",
                available: 9,
                suggestedQty: 5
              }
            ]
          }
        }),
        { status: 200 }
      );
    }

    if (url.includes("/cancel")) {
      return new Response(
        JSON.stringify({
          error: {
            code: "CONFLICT",
            message: "Cannot cancel an allocation while IN_TRANSIT.",
            requestId: "req-conflict-1"
          }
        }),
        { status: 409 }
      );
    }

    return new Response(
      JSON.stringify({
        data: {
          request: {
            requestId: "req-1",
            organisationId: "org-1",
            shelterId: "shelter-1",
            category: "blankets",
            requestedQty: 5,
            approvedQty: 5,
            allocatedQty: 5,
            fulfilledQty: 0,
            status: "APPROVED",
            requestedBy: "sm-1",
            createdAt: "2026-12-18T00:00:00.000Z",
            updatedAt: "2026-12-18T00:00:00.000Z"
          },
          allocation: {
            allocationId: "alloc-1",
            organisationId: "org-1",
            requestId: "req-1",
            centreId: "centre-1",
            shelterId: "shelter-1",
            category: "blankets",
            quantity: 5,
            taskId: "task-1",
            status: "RESERVED",
            createdBy: "admin-1",
            createdAt: "2026-12-18T00:00:00.000Z",
            updatedAt: "2026-12-18T00:00:00.000Z"
          },
          task: {
            taskId: "task-1",
            organisationId: "org-1",
            allocationId: "alloc-1",
            requestId: "req-1",
            centreId: "centre-1",
            shelterId: "shelter-1",
            category: "blankets",
            quantity: 5,
            status: "AVAILABLE",
            createdAt: "2026-12-18T00:00:00.000Z",
            updatedAt: "2026-12-18T00:00:00.000Z"
          },
          balance: {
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
          }
        }
      }),
      { status: 200 }
    );
  };

  const token = fakeAccessJwt();
  await createShelterRequest(
    token,
    "org-1",
    { shelterId: "shelter-1", category: "blankets", requestedQty: 5 },
    "idem-sr-1",
    { baseUrl: "http://api.test", fetchImpl: mockFetch }
  );
  await reviewShelterRequest(
    token,
    "org-1",
    "req-1",
    { decision: "APPROVE" },
    "idem-rev-1",
    { baseUrl: "http://api.test", fetchImpl: mockFetch }
  );
  const sugg = await fetchAllocationSuggestions(token, "org-1", "req-1", {
    baseUrl: "http://api.test",
    fetchImpl: mockFetch
  });
  assert.equal(sugg.remainingQty, 5);

  await createAllocation(
    token,
    "org-1",
    { requestId: "req-1", centreId: "centre-1", quantity: 5 },
    "idem-alloc-1",
    { baseUrl: "http://api.test", fetchImpl: mockFetch }
  );

  await assert.rejects(
    () =>
      cancelAllocation(token, "org-1", "alloc-1", "Too late", "idem-c-1", {
        baseUrl: "http://api.test",
        fetchImpl: mockFetch
      }),
    (err: unknown) => err instanceof ApiError && err.status === 409
  );
  await assert.rejects(
    () =>
      cancelShelterRequest(token, "org-1", "req-1", "No need", "idem-rc-1", {
        baseUrl: "http://api.test",
        fetchImpl: mockFetch
      }),
    (err: unknown) => err instanceof ApiError && err.status === 409
  );

  assert.equal(calls[0]?.headers.get("X-Organisation-Id"), "org-1");
  assert.equal(calls[0]?.headers.get("Idempotency-Key"), "idem-sr-1");
  assert.equal(calls[1]?.headers.get("Idempotency-Key"), "idem-rev-1");
  assert.equal(calls[3]?.headers.get("Idempotency-Key"), "idem-alloc-1");
});
