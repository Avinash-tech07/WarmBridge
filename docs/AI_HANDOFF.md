# AI HANDOFF - WarmBridge
Updated: 18 Dec 2026 ~14:38 IST; Agent: Antigravity; Phase/task: WB-P4-T03; status: COMPLETE LOCALLY (ready for Phase 5 `WB-P5-T01`; live AWS Cognito/DynamoDB/S3 & `WB-P3-T07` deployment remain deferred).

## Goal / acceptance
Implement WarmBridge organization onboarding, private S3 evidence uploads, Super Admin review with atomic `NGO_ADMIN` membership activation, scoped 24h invitations with verified `GetUser` email matching, volunteer applications/reviews, membership management, and matching Stitch UI pages with automated tests, SAM revalidation, headless Chrome checks, documentation, commit, and push.

## Completed
- **Backend infrastructure & persistence (`apps/api`):** Added `@aws-sdk/client-s3@^3.1193.0` + `@aws-sdk/s3-request-presigner@^3.1193.0`; configured fail-closed `uploadBucketName` and `inviteHmacSecret` in `src/config/env.ts`; added S3 signed upload/magic-byte adapter (`src/modules/uploads/s3Storage.ts`); implemented DynamoDB `TransactWriteCommand` + conditional single-table methods (`src/repositories/dynamodb.repositories.ts`) and deterministic test doubles (`src/repositories/inMemory.repositories.ts`).
- **Backend endpoints:**
  - Uploads: `POST /uploads/presign`, `GET /uploads/:uploadId/download` (`<= 5 MB`, JPEG/PNG/PDF allowlist + magic bytes, uploader & Super Admin authorization).
  - Organisations & facilities: `GET /public/centres`, `POST /organisations/applications`, `GET /organisations/applications/me`, `POST /organisations/:orgId/resubmit`, `GET /admin/organisations`, `POST /admin/organisations/:orgId/review` (atomic first `NGO_ADMIN` activation on `APPROVE`, `409` on concurrent review), `GET /organisations/:orgId`, `POST/GET /organisations/:orgId/centres`, `POST/GET /organisations/:orgId/shelters`.
  - Scoped 24h invitations & memberships: `POST/GET /memberships/invitations` (HMAC-SHA256 digest only), `POST /memberships/invitations/accept` (Cognito `GetUser` verified email match + atomic single-use acceptance), `GET /memberships`, `POST /memberships/:membershipId/status` (last active `NGO_ADMIN` protected).
  - Volunteers: `POST/GET /volunteer-applications`, `POST /volunteer-applications/:applicationId/review` (approved -> active `VOLUNTEER` membership).
- **Frontend Stitch pages & client (`apps/web`):** Added `src/lib/onboarding-api.ts`, `src/components/auth/session-header.tsx`, updated `/welcome`, and built `/workspaces`, `/invitations/accept`, `/ngo/apply`, `/ngo/application`, `/volunteer/apply`, `/volunteer/status`, `/ngo/volunteers`, `/admin/applications`, and `/admin/applications/[orgId]`.
- **Verification:** `npm run typecheck`, `npm run lint`, `npm run test` (`35/35`: `15` web + `20` api), `npm run build` (all 15 web routes + api build), `npm audit --omit=dev` (`0` vulnerabilities), `sam validate --lint`, `sam build` + `.aws-sam/build/WarmBridgeApiFunction/lambda.js` smoke (`GET /health` `200`, `POST /uploads/presign` `401`, `GET /public/centres` `500` fail-closed), and headless Chrome `1440px`/`390px` route + redirect + zero-overflow checks all passed.

## Mocked / Local Verification vs. Live AWS Setup
- **Verified offline:** Upload size/MIME/magic-byte checks, S3/HMAC/DynamoDB fail-closed unconfigured guards, `Idempotency-Key` replay/`409`, NGO state transitions + concurrent review conflict prevention, 24h invite HMAC/expiry/email-mismatch/replay guards, volunteer review & last-admin revocation guard, frontend validation/security headers (`apps/api/tests/onboarding.test.ts` + `apps/web/tests/onboarding.test.ts`), packaged Lambda bundle smoke, and built Next.js Chrome UI routes.
- **Still requires live AWS setup (`NOT RUN`):** Provisioned Cognito User Pool/Client (`aws.cognito.signin.user.admin` scope), provisioned DynamoDB single table (`DYNAMODB_TABLE_NAME`), private S3 bucket (`UPLOAD_BUCKET_NAME`) for real browser PUT/GET uploads, `INVITE_HMAC_SECRET` runtime configuration, `WB-P3-T07` live deployment, and Node.js 22 exact Lambda runtime execution (`v24.22.1` locally).

## Immediate Next Task: `WB-P5-T01` — Physical Blanket Donations, Walk-ins, Collection Centre Inspection & Inventory Ledger
1. Implement backend pledge/walk-in donation endpoints, inspection/receipt transitions (`only accepted stock enters available`), and Collection Centre stock ledger transactions in `apps/api` per `API_CONTRACT.md` & `DATA_MODEL.md`.
2. Build Donor dashboard, donation pledge form/history, and Collection Centre walk-in/inspection/inventory management pages in `apps/web` using Stitch references.
3. Preserve blanket-only MVP scope, keep Razorpay financial payments strictly separated from physical stock, and add automated concurrency/reconciliation tests.
