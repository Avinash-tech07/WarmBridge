# Test plan
**Status (18 Dec 2026, `WB-P4-T01` complete locally):** Phase 3 checks pass locally (`5/5` web `tsx --test` + `8/8` API health/Lambda Vitest), and Phase 4 auth/RBAC security checks pass locally (`8/8` new Vitest/Supertest tests covering RS256 JWKS verification using synthetic keys, `POST /auth/profile-sync` idempotency, unverified email rejection, `SUPER_ADMIN` escalation blocking, `GetUser` error safety, `GET /me/memberships` isolation, and scoped RBAC). Live AWS Cognito `GetUser`, live DynamoDB table operations, Node.js 22 runtime execution, and remaining Phase 4–9 domain flows remain `NOT RUN`.

| Critical scenario | Expected | Result |
|---|---|---|
| Cognito access token + `GetUser` profile sync & invite accept | Verified email matched case-insensitively; unverified email denied | PARTIAL PASS (access token JWKS RS256, `GetUser` profile sync, unverified email denial, and `GetUser` error safety tested with synthetic keys & test doubles; invitation accept & live AWS Cognito NOT RUN) |
| Approve NGO (`NEEDS_INFO` → resubmit → `APPROVE`), create centre/shelter | Active first `NGO_ADMIN`, correct tenant; `SUPER_ADMIN` cannot self-register | NOT RUN |
| Private S3 upload validation (<=5 MB, JPEG/PNG/PDF, magic bytes) | Invalid MIME/size/spoofed magic bytes or cross-user key rejected | NOT RUN |
| 24h invitation expiry & replay | Expired or already-accepted token denied | NOT RUN |
| Pledge 10, inspect 10: accept 9 reject 1 (+ walk-in check) | Stock 0 before receipt, `available=9` after; `acceptedTotal` reconciles | NOT RUN |
| Shelter request 5, reserve 5, cancel unallocated vs pre-handover | `available=4`, `reserved=5`; cancel before handover restores `available`; `IN_TRANSIT` cancel denied | NOT RUN |
| Approved volunteer claims (2h TTL), second fails; expired reclaim/release | Exactly one winner; expired `CLAIMED` task reclaimable; `IN_TRANSIT` never auto-released | NOT RUN |
| Centre confirms 5 handed over (`IN_TRANSIT`), volunteer issues 6-digit OTP | `reserved=0`, `inTransit=5`; only assigned volunteer can call `POST /deliveries/:taskId/code` | NOT RUN |
| Shelter verifies valid OTP, duplicate delivery & idempotency replay | `delivered=5`, `inTransit=0`, request `FULFILLED`; replay causes zero double count | NOT RUN |
| Wrong/expired (>10m)/locked (>=5 attempts) OTP | Denied with `400`/`429`; locked after 5 wrong attempts; stock unchanged | NOT RUN |
| Test payment (`INR`, ₹1–₹50,000, `organisationId`) + duplicate webhook | One ledger record, physical stock unchanged; out-of-range/bad signature denied | NOT RUN |
| Pending NGO, unapproved volunteer, or cross-tenant / wrong scope | Denied (`403`/`404`) | NOT RUN |
| Over-allocation / concurrent reserve | Conditional transaction rejects; no negative stock, no partial corruption | NOT RUN |

Record exact commands, output, and date in progress. Never claim unrun tests passed. Reproduce flaky failures narrowly.
