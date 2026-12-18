# Progress
Updated: 18 Dec 2026 ~14:38 IST.
Current: **Phase 4 / `WB-P4-T03` COMPLETE LOCALLY** — Organization Onboarding, Private Evidence Uploads, Scoped 24h Invitations, Volunteer Applications & Super Admin Review Flows complete (`35/35` automated tests, SAM validate/build + packaged Lambda smoke, Chrome `1440px`/`390px` verified), ready for Phase 5 (`WB-P5-T01`). **`WB-P3-T07` (live AWS deployment) remains DEFERRED.**
Completed:
- Committed milestones on `main`: Phase 1 (`858ee44`), Phase 2 (`65258dc`), `WB-P3-T01`–`T03` & `T05` (`2d2447d`), `WB-P3-T06` (`7a1e09c`), `WB-P3-T06A` (`2589709`), `WB-P3-T04` (`ac62841`), Phase 3 completion (`d6f3697`), `WB-P4-T01` backend auth/RBAC (`c07d7b4`), `WB-P4-T02` frontend Cognito auth (`213c137`).
- `WB-P4-T03` (Backend + Frontend Organization Onboarding, Private Uploads, Super Admin Review, Scoped Invitations & Volunteer Onboarding):
  - Added `@aws-sdk/client-s3@^3.1193.0` and `@aws-sdk/s3-request-presigner@^3.1193.0` to `@warmbridge/api` (`package-lock.json` updated).
  - Updated backend config, keys, idempotency, pagination, and S3 adapter: [env.ts](../apps/api/src/config/env.ts) (`uploadBucketName`, 32+ char `inviteHmacSecret`), [domain/types.ts](../apps/api/src/domain/types.ts), [dynamodbKeys.ts](../apps/api/src/lib/dynamodbKeys.ts), [idempotency.ts](../apps/api/src/lib/idempotency.ts), [pagination.ts](../apps/api/src/lib/pagination.ts), and [s3Storage.ts](../apps/api/src/modules/uploads/s3Storage.ts) (5 MB max, JPEG/PNG/PDF allowlist + magic-byte signature validation, fail-closed unconfigured behavior).
  - Extended persistence contracts & repositories ([contracts.ts](../apps/api/src/repositories/contracts.ts), [dynamodb.repositories.ts](../apps/api/src/repositories/dynamodb.repositories.ts), [inMemory.repositories.ts](../apps/api/src/repositories/inMemory.repositories.ts) for tests only) with conditional writes and `TransactWriteCommand` atomic operations for Super Admin org review, scoped invitation acceptance, and volunteer approvals.
  - Implemented and mounted API routes ([modules/index.ts](../apps/api/src/modules/index.ts), [app.ts](../apps/api/src/app.ts)):
    - [uploads.routes.ts](../apps/api/src/modules/uploads/uploads.routes.ts): `POST /uploads/presign`, `GET /uploads/:uploadId/download`
    - [organisations.routes.ts](../apps/api/src/modules/organisations/organisations.routes.ts): `GET /public/centres`, `POST /organisations/applications`, `GET /organisations/applications/me`, `POST /organisations/:orgId/resubmit`, `GET /admin/organisations`, `POST /admin/organisations/:orgId/review`, `GET /organisations/:orgId`, `POST /organisations/:orgId/centres`, `GET /organisations/:orgId/centres`, `POST /organisations/:orgId/shelters`, `GET /organisations/:orgId/shelters`
    - [memberships.routes.ts](../apps/api/src/modules/memberships/memberships.routes.ts): kept `GET /me/memberships`; added `POST /memberships/invitations`, `GET /memberships/invitations`, `POST /memberships/invitations/accept`, `GET /memberships`, `POST /memberships/:membershipId/status`
    - [volunteers.routes.ts](../apps/api/src/modules/volunteers/volunteers.routes.ts): `POST /volunteer-applications`, `GET /volunteer-applications`, `POST /volunteer-applications/:applicationId/review`
  - Built frontend onboarding client ([onboarding-api.ts](../apps/web/src/lib/onboarding-api.ts)), shared session workspace top bar ([session-header.tsx](../apps/web/src/components/auth/session-header.tsx)), updated [welcome/page.tsx](../apps/web/src/app/welcome/page.tsx), and implemented Stitch onboarding pages:
    - [workspaces/page.tsx](../apps/web/src/app/workspaces/page.tsx) (`/workspaces`)
    - [invitations/accept/page.tsx](../apps/web/src/app/invitations/accept/page.tsx) (`/invitations/accept`)
    - [ngo/apply/page.tsx](../apps/web/src/app/ngo/apply/page.tsx) (`/ngo/apply`)
    - [ngo/application/page.tsx](../apps/web/src/app/ngo/application/page.tsx) (`/ngo/application`)
    - [volunteer/apply/page.tsx](../apps/web/src/app/volunteer/apply/page.tsx) (`/volunteer/apply`)
    - [volunteer/status/page.tsx](../apps/web/src/app/volunteer/status/page.tsx) (`/volunteer/status`)
    - [ngo/volunteers/page.tsx](../apps/web/src/app/ngo/volunteers/page.tsx) (`/ngo/volunteers`)
    - [admin/applications/page.tsx](../apps/web/src/app/admin/applications/page.tsx) (`/admin/applications`)
    - [admin/applications/[orgId]/page.tsx](../apps/web/src/app/admin/applications/[orgId]/page.tsx) (`/admin/applications/[orgId]`)
  - Added automated backend & frontend tests in [apps/api/tests/onboarding.test.ts](../apps/api/tests/onboarding.test.ts) (`4` comprehensive multi-step suite tests) and [apps/web/tests/onboarding.test.ts](../apps/web/tests/onboarding.test.ts) (`3` tests).
Verification results (18 Dec 2026, Windows 11, Node.js `v24.22.1`, npm `11.19.1`, AWS SAM CLI `1.175.0`, headless Google Chrome):
- `npm run typecheck`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run lint`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run test`: **PASS** (`35/35` total: `@warmbridge/web` `15/15` `tsx --test` across `api-client.test.ts`, `auth.test.ts`, `onboarding.test.ts`; `@warmbridge/api` `20/20` across 4 Vitest files `health.test.ts` (5), `lambda.test.ts` (3), `auth.test.ts` (8), `onboarding.test.ts` (4)).
- `npm run build`: **PASS** (`@warmbridge/web` Next.js 16.5.3 Turbopack build for all 15 app routes + `@warmbridge/api` `tsc -p tsconfig.build.json`).
- `npm audit --omit=dev`: **PASS** (`found 0 vulnerabilities`).
- `sam validate --lint --template-file infra/template.yaml --region ap-south-1`: **PASS** (`infra/template.yaml is a valid SAM Template`).
- `sam build --template-file infra/template.yaml --build-dir .aws-sam/build` + Node smoke on `.aws-sam/build/WarmBridgeApiFunction/lambda.js`: **PASS** (`GET /health` -> `200 ok`; `POST /uploads/presign` unauth -> `401 UNAUTHORIZED`; `GET /public/centres` unconfigured -> `500 INTERNAL_ERROR` fail-closed).
- Headless Chrome verification (`1440x900` & `390x844`): **PASS** (HTTP `200` on all 9 new routes, unauthenticated redirect to `/login` on protected routes, `noHorizontalOverflow: true` across both desktop and mobile viewports).
- **Not Run / Still Requires Live AWS Setup:**
  - Live Cognito User Pool/GetUser, live DynamoDB table & `TransactWriteCommand`, and live S3 presigned upload/download (`UPLOAD_BUCKET_NAME`, `DYNAMODB_TABLE_NAME`, `INVITE_HMAC_SECRET`).
  - Manual human visual pixel-diff & screen-reader inspection.
  - `WB-P3-T07` live AWS deployment (deferred) and Node.js 22 exact Lambda runtime execution (`v24.22.1` locally).
Next action: **Phase 5 (`WB-P5-T01`) — Physical Blanket Donations, Walk-ins, Collection Centre Inspection & Inventory Ledger.**
