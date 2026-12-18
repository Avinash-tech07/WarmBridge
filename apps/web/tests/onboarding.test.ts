import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../src/lib/api-client";
import {
  acceptInvitation,
  presignEvidenceUpload,
  reviewOrganisationApplication,
  submitOrganisationApplication,
  submitVolunteerApplication,
  updateOrganisationMembershipStatus,
  validateEvidenceFile
} from "../src/lib/onboarding-api";

function makeAccessJwt(sub = "user-1"): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256" })).toString(
    "base64url"
  );
  const body = Buffer.from(
    JSON.stringify({ sub, token_use: "access" })
  ).toString("base64url");
  return `${header}.${body}.sig`;
}

function makeIdJwt(sub = "user-1"): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256" })).toString(
    "base64url"
  );
  const body = Buffer.from(JSON.stringify({ sub, token_use: "id" })).toString(
    "base64url"
  );
  return `${header}.${body}.sig`;
}

test("validateEvidenceFile enforces 5 MB limit and PDF/JPEG/PNG allowlist", () => {
  assert.notEqual(
    validateEvidenceFile({ type: "text/plain", size: 100 }),
    null
  );
  assert.notEqual(
    validateEvidenceFile({ type: "application/pdf", size: 0 }),
    null
  );
  assert.notEqual(
    validateEvidenceFile({ type: "application/pdf", size: 5 * 1024 * 1024 + 1 }),
    null
  );
  assert.equal(
    validateEvidenceFile({ type: "application/pdf", size: 1024 }),
    null
  );
  assert.equal(validateEvidenceFile({ type: "image/png", size: 2048 }), null);
});

test("onboarding client functions enforce access token usage and transmit required security headers", async () => {
  const idToken = makeIdJwt();
  const accessToken = makeAccessJwt();

  await assert.rejects(
    () =>
      presignEvidenceUpload(
        idToken,
        { contentType: "application/pdf", sizeBytes: 1024 },
        { baseUrl: "http://localhost:4000" }
      ),
    (err: unknown) => err instanceof ApiError && err.status === 401
  );

  let capturedMethod = "";
  let capturedHeaders: Record<string, string> = {};

  const org = await submitOrganisationApplication(
    accessToken,
    {
      name: "Hope Blankets",
      representative: "Arjun Mehta",
      contact: { email: "contact@hope.org", phone: "+91 9820000000" },
      address: "100 Main Road",
      evidenceKeys: ["evidence/user-1/file.pdf"]
    },
    {
      baseUrl: "http://localhost:4000",
      idempotencyKey: "client-idem-1",
      fetchImpl: async (_url, init) => {
        capturedMethod = String(init?.method);
        capturedHeaders = init?.headers as Record<string, string>;
        return new Response(
          JSON.stringify({
            data: {
              organisation: {
                organisationId: "org-1",
                name: "Hope Blankets",
                representative: "Arjun Mehta",
                contact: { email: "contact@hope.org", phone: "+91 9820000000" },
                address: "100 Main Road",
                evidenceKeys: ["evidence/user-1/file.pdf"],
                status: "PENDING_REVIEW",
                createdBy: "user-1",
                createdAt: "2026-12-18T00:00:00.000Z",
                updatedAt: "2026-12-18T00:00:00.000Z"
              }
            }
          }),
          { status: 201, headers: { "content-type": "application/json" } }
        );
      }
    }
  );

  assert.equal(capturedMethod, "POST");
  assert.equal(capturedHeaders.Authorization, `Bearer ${accessToken}`);
  assert.equal(capturedHeaders["Idempotency-Key"], "client-idem-1");
  assert.equal(org.status, "PENDING_REVIEW");

  // Org-scoped mutation includes X-Organisation-Id
  let orgHeader = "";
  await updateOrganisationMembershipStatus(
    accessToken,
    "org-1",
    "mem-2",
    { status: "SUSPENDED" },
    {
      baseUrl: "http://localhost:4000",
      fetchImpl: async (_url, init) => {
        orgHeader = (init?.headers as Record<string, string>)["X-Organisation-Id"] ?? "";
        return new Response(
          JSON.stringify({
            data: {
              membership: {
                membershipId: "mem-2",
                organisationId: "org-1",
                userId: "user-2",
                role: "VOLUNTEER",
                scopeType: "ORGANISATION",
                scopeId: "ORGANISATION",
                status: "SUSPENDED",
                createdAt: "2026-12-18T00:00:00.000Z",
                updatedAt: "2026-12-18T00:00:00.000Z"
              }
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
    }
  );
  assert.equal(orgHeader, "org-1");
});

test("onboarding client propagates API errors and unconfigured storage errors without fake success", async () => {
  const accessToken = makeAccessJwt();

  await assert.rejects(
    () =>
      reviewOrganisationApplication(
        accessToken,
        "org-1",
        { decision: "APPROVE" },
        {
          baseUrl: "http://localhost:4000",
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                error: {
                  code: "CONFLICT",
                  message: "Organisation application already reviewed.",
                  requestId: "req-409"
                }
              }),
              { status: 409, headers: { "content-type": "application/json" } }
            )
        }
      ),
    (err: unknown) =>
      err instanceof ApiError &&
      err.status === 409 &&
      err.code === "CONFLICT" &&
      err.requestId === "req-409"
  );

  await assert.rejects(
    () =>
      acceptInvitation(accessToken, "token-value-1234567890", {
        baseUrl: "http://localhost:4000",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              error: {
                code: "FORBIDDEN",
                message: "Verified account email does not match this invitation."
              }
            }),
            { status: 403, headers: { "content-type": "application/json" } }
          )
      }),
    (err: unknown) => err instanceof ApiError && err.status === 403
  );

  await assert.rejects(
    () =>
      submitVolunteerApplication(
        accessToken,
        { organisationId: "org-1", availability: "Weekends" },
        {
          baseUrl: "http://localhost:4000",
          fetchImpl: async () => {
            throw new TypeError("fetch failed");
          }
        }
      ),
    (err: unknown) => err instanceof ApiError && err.code === "NETWORK_ERROR"
  );
});
