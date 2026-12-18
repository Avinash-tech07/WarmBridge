# Test plan
**Status (18 Dec 2026, `WB-P5-T01` complete locally):** Local automated checks pass (`18/18` web `tsx --test` covering API client, Cognito client adapter validation/errors, access-token checks, session restore/expiry/sign-out, onboarding client headers/file checks, and blanket pledge/inspection/invariant client helpers; `24/24` API Vitest tests across 5 suites covering `/health`, Lambda adapter, RS256 JWKS & RBAC, onboarding/uploads/invites/volunteers, and blanket pledges, walk-ins, inspect-and-receive reconciliation, concurrent double-inspection rejection, and fail-closed DynamoDB persistence; SAM `validate --lint` + `build` + packaged `lambda.js` smoke; headless Chrome `1440px`/`390px` route, `/donor/pledge` CTA, auth-gate, and zero-overflow checks). Live AWS Cognito/DynamoDB/S3 execution, live Vercel runtime deployment, manual human visual review, and Node.js 22 exact Lambda runtime execution remain `NOT RUN`.

| Critical scenario | Expected | Result |
|---|---|---|
| Cognito access token + `GetUser` profile sync & invite accept | Verified email matched case-insensitively; unverified email denied | PARTIAL PASS (verified offline with cryptographic JWT fixtures & `GetUser`/repository test doubles; live AWS Cognito NOT RUN) |
| Approve NGO (`NEEDS_INFO` → resubmit → `APPROVE`), create centre/shelter | Active first `NGO_ADMIN`, correct tenant; `SUPER_ADMIN` cannot self-register | PARTIAL PASS (verified offline in `apps/api/tests/onboarding.test.ts` with conditional/atomic repository doubles; live DynamoDB `TransactWriteCommand` NOT RUN) |
| Private S3 upload validation (<=5 MB, JPEG/PNG/PDF, magic bytes) | Invalid MIME/size/spoofed magic bytes or cross-user key rejected | PARTIAL PASS (verified offline in `onboarding.test.ts` & `apps/web/tests/onboarding.test.ts` + fail-closed `AwsS3StorageAdapter` config checks; live S3 presign/upload NOT RUN) |
| 24h invitation expiry & replay | Expired or already-accepted token denied | PARTIAL PASS (verified offline in `apps/api/tests/onboarding.test.ts`; live DynamoDB TTL/transactions NOT RUN) |
| Pledge 10, inspect 10: accept 9 reject 1 (+ walk-in check) | Stock 0 before receipt, `available=9` after; `acceptedTotal` reconciles | PARTIAL PASS (verified offline in `apps/api/tests/donations.test.ts` + `apps/web/tests/donations.test.ts` with idempotency, PII denial, concurrent race rejection, and invariant checks; live DynamoDB NOT RUN) |
| Shelter request 5, reserve 5, cancel unallocated vs pre-handover | `available=4`, `reserved=5`; cancel before handover restores `available`; `IN_TRANSIT` cancel denied | NOT RUN |
| Approved volunteer claims (2h TTL), second fails; expired reclaim/release | Exactly one winner; expired `CLAIMED` task reclaimable; `IN_TRANSIT` never auto-released | NOT RUN |
| Centre confirms 5 handed over (`IN_TRANSIT`), volunteer issues 6-digit OTP | `reserved=0`, `inTransit=5`; only assigned volunteer can call `POST /deliveries/:taskId/code` | NOT RUN |
| Shelter verifies valid OTP, duplicate delivery & idempotency replay | `delivered=5`, `inTransit=0`, request `FULFILLED`; replay causes zero double count | NOT RUN |
| Wrong/expired (>10m)/locked (>=5 attempts) OTP | Denied with `400`/`429`; locked after 5 wrong attempts; stock unchanged | NOT RUN |
| Test payment (`INR`, ₹1–₹50,000, `organisationId`) + duplicate webhook | One ledger record, physical stock unchanged; out-of-range/bad signature denied | NOT RUN |
| Pending NGO, unapproved volunteer, or cross-tenant / wrong scope | Denied (`403`/`404`) | NOT RUN |
| Over-allocation / concurrent reserve | Conditional transaction rejects; no negative stock, no partial corruption | NOT RUN |

Record exact commands, output, and date in progress. Never claim unrun tests passed. Reproduce flaky failures narrowly.
