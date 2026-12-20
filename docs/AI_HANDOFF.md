# AI HANDOFF - WarmBridge

## Final Team page

Added the public /team route and Team navigation after Trust, using both supplied portraits converted to WebP. Shared credit, complete biographies and social links are included. Desktop navigation uses the expanded header at xl and the existing menu at narrower widths. Frontend typecheck, lint, production build (59 routes), and git diff check PASS. Landing tests PASS. The test runner also ran the broader frontend suite (40 passed, 1 existing long browser journey timed out at 240 seconds). Focused production browser verification at 1440px and 390px PASS for photos, layout, navigation order and mobile menu interaction. No backend, infrastructure, environment, README or decision record changes. No deployment or push performed.


## Improvement 03 deployment hotfix

CloudFormation MapKey creation failed with AccessDenied and rolled back. Removed the AWS map API key resource/output and switched the shared MapLibre style to OpenFreeMap Liberty. The existing AWS Places V2 geocoding and realtime infrastructure are retained. Local QA PASS: focused infrastructure tests 6/6, typecheck, lint, full tests 129/129 (41 web, 88 API), production build, diff check, SAM validation and SAM build for all three Lambda functions. Browser checks at 1440px and 390px passed with external map requests blocked. Live tile rendering and deployment verification NOT RUN. No decision record change.

## Improvement 03/11 · 20 December 2026

Codex implemented Improvement 03 on main from a0aae71. Review [the operating guide](REALTIME.md) and current API, data, security and test contracts before rollout. Stream signals carry no GPS or privileges. The browser must revalidate REST state after reconnect. An assignment change or handover invalidates old fixes. Volunteers start a new sharing session for the shelter leg. The recipient issues the code and the volunteer verifies it. GPS cannot complete a transaction.

Human next step is a backend-first changeset review for warmbridge-dev, ap-south-1, production. Preserve storage, user pool, HTTP endpoint and all existing records. Coordinate the client cutover since old clients lack the required origin. Configure NEXT_PUBLIC_WEBSOCKET_URL from the deployed stack. OpenFreeMap Liberty needs no map key, then release the frontend. Have NGO admins confirm legacy facilities. Follow the live acceptance checklist in [REALTIME.md](REALTIME.md). No push, changeset execution, production writes or deployment by Codex. Improvements 04–11 remain unspecified.

Local gates on Windows — PASS typecheck, lint, 129 tests (41 web including Chrome CDP, 88 API across 13 suites), production build (58 web routes plus API), diff check and SAM validation. SAM build PASS for HTTP, socket and stream handlers. Initial WebSocket header typing and React effect lint findings were corrected before the final run. The Chrome test runner emitted a Node DEP0190 child process warning. Live WebSocket delivery, map tiles, field GPS and production UAT NOT RUN. Browser fixtures simulate socket, GPS and REST. No new design exports or decision record. See [operating limits](REALTIME.md).

## Historical snapshot · Improvement 02/11

Updated: 20 Dec 2026 ~15:05 IST; Agent: Antigravity; Phase/task: WB-PROFILE-ADDRESS-01 (Improvement 02/11); status: LOCAL COMMIT COMPLETE (awaiting human review before push, manual SAM backend deploy, and Vercel rollout).

## Goal / acceptance
Implement a complete, Stitch-designed editable **My Profile** (`/profile`) experience shared across all six WarmBridge roles (`DONOR`, `SUPER_ADMIN`, `NGO_ADMIN`, `CENTRE_MANAGER`, `SHELTER_MANAGER`, `VOLUNTEER`) with private S3 profile photos (`profile-avatars/<userId>/*`, <=3 MB, JPEG/PNG/WebP), E.164 normalized phone (`libphonenumber-js`) & Unicode names, optimistic-locked DynamoDB updates preserving edits across Cognito re-syncs, and reusable **Amazon Location Service Places V2** (`ap-south-1`, `IntendedUse: "Storage"`) India address autocomplete (`PROVIDER_MATCHED` | `APPROXIMATE` | `MANUAL_UNVERIFIED`) ready for Improvement #3 map features.

## Summary of Fixes (`WB-PROFILE-ADDRESS-01`)
- **Infrastructure & Dependencies:**
  - Added `@aws-sdk/client-geo-places` and `libphonenumber-js` to `@warmbridge/api` (`0` production vulnerabilities).
  - Updated `infra/template.yaml` with `LOCATION_PLACES_ENABLED: "true"`, `ProfileAvatarBucketPrefixAccess` (`s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` on `${WarmBridgeEvidenceBucket.Arn}/profile-avatars/*`), and `GeoPlacesAddressAccess` (`geo-places:Autocomplete`, `geo-places:GetPlace` on `arn:${AWS::Partition}:geo-places:${AWS::Region}::provider/default`). Added assertions in `apps/api/tests/infra.test.ts` and config docs in `apps/api/src/config/env.ts` / `.env.example`.
- **Stitch UI & Frontend (`apps/web`):**
  - Created Desktop (`1440px`) and Mobile (`390px`) blueprints via Google Stitch MCP in `design-references/profile/` and registered Screen Group `53` in `design-references/INDEX.md`.
  - Built `/profile` (`app/profile/page.tsx`, `components/profile/profile-workspace.tsx`), reusable `VerifiedAddressSelector` (`components/location/verified-address-selector.tsx`), `UserAvatar` (`components/shared/user-avatar.tsx`), `SidebarFooterActions` (`components/layout/sidebar-footer-actions.tsx`), `lib/profile-api.ts`, and integrated `My Profile` + live avatar updates into `AppHeader`, `WorkspaceTopBar`, `PublicHeader`, `/welcome`, `/workspaces`, `AuthSessionProvider` (`updateCachedSessionProfile`), and all 6 role sidebars.
- **Backend (`apps/api`):**
  - Extended `UserProfile` (`phoneVerified`, `avatarKey`, `address`, `version`) and `GeoAddress` in `domain/types.ts`, fixed `upsertFromCognito` attribute preservation (`if_not_exists`) & `updateProfile` optimistic concurrency (`expectedVersion` `409` + `REMOVE` for clears) in `dynamodb.repositories.ts` and `inMemory.repositories.ts`.
  - Added `GET/PATCH /me/profile`, `POST /me/avatar/presign|confirm`, `GET/DELETE /me/avatar` (`modules/profile/profile.routes.ts`), `WebP` magic-byte validation & S3 delete cleanup (`modules/uploads/s3Storage.ts`, restricting `/uploads/:uploadId/download` avatars to owner-only), and `GET /locations/suggestions` (`30 req/min` user rate limit, 60s cache, `503` fail-closed when unconfigured) + `POST /locations/resolve` (`modules/locations/locations.routes.ts`, `geoPlacesProvider.ts` using HMAC `placeProofToken` backed by existing `/warmbridge/production/otp-hmac-secret`).
- **Verification (20 Dec 2026):** `npm run typecheck` **PASS**, `npm run lint` **PASS** (0 warnings), `npm run test` **PASS** (**`98/98`**: `41/41` web incl. 6-role Chrome CDP E2E for `/profile`, avatar upload/reload/removal, keyboard autocomplete, manual toggle & `1440px`/`390px` responsive overflow + `57/57` API across `12` Vitest suites), `npm run build` **PASS** (`57` Next.js routes + API), `sam validate --lint` **PASS**, `sam build` **PASS**, `git diff --check` **PASS**.

## AWS Deployment Requirement (Human Execution Required — Deploy Backend First)
**YES — AWS SAM CloudFormation changeset deployment (`WarmBridgeApiFunction` IAM + env + code) IS REQUIRED BEFORE relying on the updated Vercel frontend.**
- **IAM & Free Plan Cost Notes:** Deploying adds `ProfileAvatarBucketPrefixAccess`, `GeoPlacesAddressAccess`, and `LOCATION_PLACES_ENABLED=true`. `GetPlace` uses `IntendedUse: "Storage"` (mandatory AWS compliance for storing coordinates in DynamoDB) and `Autocomplete` uses `IntendedUse: "SingleUse"` with a `30 req/min` per-user limit & 60s cache to stay within promotional/Free Plan budgets. No new DynamoDB GSIs, Cognito changes, or manual SSM parameters are required (`placeProofToken` reuses existing `/warmbridge/production/otp-hmac-secret`).
1. Deploy backend first (inspect changeset before approving):
   ```powershell
   $env:PATH = "$PWD\node_modules\.bin;$env:PATH"
   sam build --template-file infra/template.yaml --build-dir .aws-sam/build
   sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --resolve-s3 --capabilities CAPABILITY_IAM --no-execute-changeset
   ```
2. Verify changeset updates only `WarmBridgeApiFunction` + its execution role (`ProfileAvatarBucketPrefixAccess` + `GeoPlacesAddressAccess`), then execute manually.
3. Push local commits to `origin/main` so Vercel deploys the matching frontend (`https://warmbridge-weld.vercel.app/`), and run live UAT across all 6 roles on `/profile` (avatar upload/reload, AWS Location Places V2 Indian address lookup & save, manual fallback, and private PII check against `/public/centres`).

---

## Previous Handoff Snapshot (`WB-ROLE-RBAC-UX-01` — Improvement 01/11)
Eliminate role confusion and authorization loopholes across all six WarmBridge roles (`DONOR`, `SUPER_ADMIN`, `NGO_ADMIN`, `CENTRE_MANAGER`, `SHELTER_MANAGER`, `VOLUNTEER`) by enforcing centralized `effectiveAccountRole` capability resolution (active specialized roles override default/legacy `DONOR` fallback) and atomic **One-NGO-Per-Account** ownership (`USER#<userId>` / `ORG_OWNERSHIP`) across frontend UI, backend Express API, and DynamoDB repositories, while preserving multi-centre and multi-shelter management within one approved NGO.

## Summary of Fixes (`WB-ROLE-RBAC-UX-01`)
- **Backend (`apps/api`):**
  - Created `apps/api/src/middleware/effectiveRole.ts` (`resolveEffectiveAccountCapabilities`, `loadEffectiveAccountCapabilities`, `assertEffectiveDonorAccount`, `requireEffectiveDonorAccount` returning `403 FORBIDDEN`, never `401`).
  - Added `orgCreatorOwnershipKey(userId)` (`PK: USER#<userId>`, `SK: ORG_OWNERSHIP`) in `apps/api/src/lib/dynamodbKeys.ts` and atomic lock enforcement in `dynamodb.repositories.ts` and `inMemory.repositories.ts` (`PENDING_REVIEW | NEEDS_INFO | APPROVED | SUSPENDED` blocked `409`; `REJECTED` unlocks fresh re-application; `NEEDS_INFO` permits own resubmit).
  - Enforced `effectiveRole` on `donations.routes.ts`, `payments.routes.ts`, `uploads.routes.ts`, `organisations.routes.ts`, `volunteers.routes.ts` (+ cross-org duplicate check + review-approval `409` if applicant became specialized), and `memberships.routes.ts` (`403` on new invitation acceptance for active specialized users, preserving `409` on token replay). Preserved multi-centre and multi-shelter creation inside an approved NGO.
- **Frontend (`apps/web`):**
  - Added `apps/web/src/lib/effective-role.ts`, delegated `session.ts` routing to it, added `DonorOnlyRouteGuard` & `SpecializedRoleRestrictedCard` (`components/auth/donor-only-gate.tsx`), guarded all 6 `/donor/*` routes + `/ngo/apply`, `/ngo/application`, `/volunteer/apply`, `/volunteer/status`, and `/invitations/accept`, removed the active volunteer "Apply to Volunteer with Another NGO" card on `/volunteer`, and added role-aware landing/header/footer/welcome/workspaces/centres components (`role-aware-public-ctas.tsx`, `public-footer.tsx`, `public-header.tsx`, `welcome/page.tsx`, `workspaces/page.tsx`, `centres/page.tsx`).
- **Verification (20 Dec 2026):** `npm run typecheck` **PASS**, `npm run lint` **PASS**, `npm run test` **PASS** (`87/87`: `37/37` web incl. 6-role Chrome CDP E2E at `1440px`/`390px` + `50/50` API across `11` Vitest suites incl. `DynamoOrganisationRepository` legacy `ORG_OWNERSHIP` lazy-backfill + sibling-preservation tests), `npm run build` **PASS** (`56` routes + API), `sam validate --lint` **PASS**, `sam build` **PASS**, `git diff --check` **PASS**.

## AWS Deployment Requirement (Human Execution Required — Deploy Backend First)
**YES — AWS Lambda redeployment via SAM is required BEFORE relying on the updated Vercel frontend**, because Express backend capability guards (`effectiveRole.ts`), cross-org volunteer duplicate checks, review-approval conflict checks, and DynamoDB `ORG_OWNERSHIP` conditional lock writes changed in `apps/api`. No CloudFormation table/GSI schema changes, Cognito changes, or SSM secret edits are needed; note any pre-existing duplicate/test NGO records created prior to `ORG_OWNERSHIP` remain untouched and legacy `DONOR` memberships are safely overridden by active specialized roles.
1. Deploy backend first (review changeset, do not deploy blindly):
   ```powershell
   $env:PATH = "$PWD\node_modules\.bin;$env:PATH"
   sam build --template-file infra/template.yaml --build-dir .aws-sam/build
   sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --resolve-s3 --capabilities CAPABILITY_IAM --no-execute-changeset
   ```
2. Inspect the CloudFormation changeset (`WarmBridgeApiFunction` Lambda code update only) and execute it manually.
3. Push the approved local commit to `origin/main` so Vercel builds the matching frontend (`https://warmbridge-weld.vercel.app/`), then verify live 6-role UAT (Confirming `SUPER_ADMIN`/`NGO_ADMIN`/`CENTRE_MANAGER`/`SHELTER_MANAGER`/`VOLUNTEER` see zero Donor/Volunteer/NGO-apply actions, `NGO_ADMIN` can still create multiple centres/shelters, and `403` never triggers logout).

---

## Previous Handoff Snapshot (`WB-DELIVERY-OTP-REDESIGN` — 19 Dec 2026)
- **Goal / acceptance:** Redesign delivery verification from Volunteer-issued/Shelter-verified OTP to **Recipient-Owned OTP** (`Assigned Volunteer requests OTP` → `Destination Shelter Manager verifies blankets & generates 6-digit OTP` → `Shelter shares OTP directly` → `Assigned Volunteer enters OTP & atomically completes delivery`).

## Summary of Fixes
- **Backend (`apps/api`):**
  - Updated `DeliveryVerificationStatus` (`REQUESTED | ACTIVE | VERIFIED | LOCKED`) and optional request/generation metadata in `apps/api/src/domain/types.ts`, `contracts.ts`, `dynamodb.repositories.ts`, and `inMemory.repositories.ts`.
  - Replaced `POST /deliveries/:taskId/code` in `apps/api/src/modules/deliveries/deliveries.routes.ts` with:
    - `GET /deliveries/:taskId/otp-status` (non-secret status only)
    - `POST /deliveries/:taskId/request-otp` (assigned `VOLUNTEER` only; preserves unexpired `ACTIVE` OTP without clobbering)
    - `POST /deliveries/:taskId/generate-otp` (destination `SHELTER_MANAGER` only; `{ regenerate?: boolean }` with 30s cooldown)
    - `POST /deliveries/:taskId/verify` (assigned `VOLUNTEER` only; atomic `IN_TRANSIT → DELIVERED` & `inTransit → delivered`)
- **Frontend (`apps/web`):**
  - Updated `apps/web/src/lib/deliveries-api.ts` and rebuilt `/volunteer/otp/[taskId]`, `/shelter/verify/[taskId]`, `/volunteer/in-transit/[taskId]`, `/volunteer`, `/shelter/deliveries`, and `landing-data.ts` copy for Recipient-Owned OTP (including Shelter reload safe recovery via controlled `Regenerate OTP`).
- **Verification (19 Dec 2026):** `npm run typecheck` **PASS**, `npm run lint` **PASS**, `npm run test` **PASS** (`79/79`: `36` web including 2-user headless Chrome CDP OTP + `1440px`/`390px` layout check + `43` API across `10` Vitest suites), `npm run build` **PASS** (56 routes + API), `sam validate --lint` **PASS**, `sam build` (with `node_modules/.bin` on `PATH` for hoisted `esbuild`) **PASS**.

## AWS Deployment Requirement (Human Execution Required)
**YES — AWS Lambda redeployment via SAM is required** before deploying/using the redesigned Vercel frontend, because Express routes and role guards changed (`POST /deliveries/:taskId/request-otp`, `POST /deliveries/:taskId/generate-otp`, `GET /deliveries/:taskId/otp-status`, and `VOLUNTEER` enforcement on `POST /deliveries/:taskId/verify`). No DynamoDB schema changes, Cognito changes, or `/warmbridge/production/otp-hmac-secret` edits are needed.
1. Deploy backend first (review changeset, do not deploy blindly):
   ```powershell
   $env:PATH = "$PWD\node_modules\.bin;$env:PATH"
   sam build --template-file infra/template.yaml --build-dir .aws-sam/build
   sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --resolve-s3 --capabilities CAPABILITY_IAM --no-execute-changeset
   ```
2. Inspect the CloudFormation changeset (`WarmBridgeApiFunction` Lambda code update only) and execute it manually.
3. Push approved commit to `origin/main` so Vercel builds the matching frontend (`https://warmbridge-weld.vercel.app/`), then run live 2-user UAT (`VOLUNTEER` + `SHELTER_MANAGER`).

## Summary of Fixes
- **Auth & Refresh Resilience (`apps/web/src/lib/cognito-auth.ts`, `session.ts`, `login/page.tsx`, `public-header.tsx`):**
  - Preserved browser Cognito tokens across transient `NETWORK_ERROR` refresh failures; avoided wiping `localStorage` unless Cognito/backend explicitly rejects credentials.
  - Changed login success navigation to `router.replace` so browser Back stays inside app workspaces.
  - Made `PublicHeader` session-aware so signed-in users visiting `/` or `/centres` see `Dashboard`, `Workspaces`, and `Sign Out` instead of `Sign In`.
- **NGO Admin & Multi-Role Workspace Isolation (`session.ts`, `welcome/page.tsx`, `ngo/overview/page.tsx`, `ngo/*.tsx`):**
  - `resolveDefaultPostLoginRoute` routes single-role `NGO_ADMIN` directly to `/ngo/overview?orgId=...`, `SUPER_ADMIN` to `/admin`, and multi-role users to `/workspaces`.
  - Fixed `/ngo/overview` quick CTA to open `/ngo/centres?orgId=...`, added `NGO Admin Command Dashboard` panel on `/welcome`, added `session.status === "error"` retry banners + `"Return to Workspaces"` links across all 8 `/ngo/*` routes, and verified zero Donor actions inside NGO/Super Admin sidebars.
- **Verification:** `npm run typecheck`, `npm run lint`, `npm run test` (`79/79`: `36` web including `browser-session-e2e.test.ts` headless Chrome CDP checks + `43` api across `10` Vitest suites), `npm run build` (`56` Next.js routes), and `git diff --check` passed.

## Remaining Live Check (Human Execution)
1. Confirm Vercel deployed the latest `main` commit on `https://warmbridge-weld.vercel.app/`.
2. Verify live `SUPER_ADMIN` (`/admin`), approved `NGO_ADMIN` (`/ngo/overview` + `/ngo/centres`), multi-role `/workspaces` switching, hard-refresh/deep-link/back-forward session persistence, and Razorpay Test Mode checkout (`/donor/donate-money`).

## Completed
- **SAM Infrastructure (`infra/template.yaml`, `infra/README.md`):**
  - `WarmBridgeHttpApi` (`AWS::Serverless::HttpApi`, `PayloadFormatVersion: "2.0"`, `GET /health` + `$default` `ApiCatchAll`), `WarmBridgeApiFunction` (`nodejs22.x`, `256 MB`, `15s`, JSON `7d` logs, omitting `ReservedConcurrentExecutions` to prevent Free Plan quota blocking), Cognito `WarmBridgeUserPool` + public SPA `WarmBridgeUserPoolClient` (`GenerateSecret: false`, `ALLOW_USER_SRP_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`, no paid SMS MFA/Advanced Security), DynamoDB `WarmBridgeTable` (`PAY_PER_REQUEST`, `PK`/`SK`, `GSI1`–`GSI3`, `expiresAtEpochSec` TTL, `DeletionProtectionEnabled: true`, `DeletionPolicy: Retain`), private S3 `WarmBridgeEvidenceBucket` (public access blocked, `SSEAlgorithm: AES256`, HTTPS-only, `AllowedOrigins` CORS).
  - Least-privilege IAM scoped strictly to log group, `WarmBridgeTable` + `/index/*` (zero `dynamodb:Scan`), S3 `/evidence/*`, and Standard SSM `/<prefix>/<env>/*`.
- **Secrets Loader & Super Admin Bootstrap (`apps/api`):**
  - Added `@aws-sdk/client-ssm@^3.1193.0`, `SSM_PARAM_PREFIX` (`env.ts`), `resolveRuntimeSecretsFromSsm` (`src/config/ssmSecrets.ts`), async cold-start loading (`src/lambda.ts`), and `bootstrapSuperAdmin.ts` (`AdminGetUser` verified email + single-admin guard + conditional transaction).
- **Verification:** `npm run typecheck`, `npm run lint`, `npm run test` (**`72/72`**: `30` web + `42` api across `10` Vitest suites), `npm run build`, `npm audit --omit=dev` (`0` vulnerabilities), `sam validate --lint`, `sam build` (`lambda.js`), and Lambda smoke tests passed.

## Stage Distinction & Pending Work
- **Phase 2 (`WB-CLOUD-P2`):** Locally prepared and verified.
- **Phase 3 (Pending Human Execution):** Manual changeset deploy (`infra/template.yaml` -> `warmbridge-dev` in `ap-south-1`), Standard SSM secret population, and `bootstrapSuperAdmin.ts`.
- **Phase 4+ (Pending Post-Deploy):** Vercel `NEXT_PUBLIC_*` env var configuration/redeploy, Razorpay Test Mode webhook URL registration, live multi-role E2E test, CloudWatch & billing verification, and Node.js 22 cloud Lambda runtime check.

## Immediate Next Action: Phase 3 Manual AWS Deployment
Follow the 14-step PowerShell runbook in `docs/AWS_RUNBOOK.md` (`sts get-caller-identity` -> billing/credit check -> `sam validate/build` -> `--no-execute-changeset` -> inspect -> human approve -> execute -> test `/health` -> configure SSM secrets -> `bootstrapSuperAdmin.ts` -> connect Vercel & Razorpay webhook -> run live E2E).
