# AI HANDOFF - WarmBridge
Updated: 19 Dec 2026 ~21:17 IST; Agent: Antigravity; Phase/task: WB-DELIVERY-OTP-REDESIGN; status: LOCAL IMPLEMENTATION COMPLETE (awaiting human review before commit/push and manual SAM backend deploy).

## Goal / acceptance
Redesign delivery verification from Volunteer-issued/Shelter-verified OTP to **Recipient-Owned OTP** (`Assigned Volunteer requests OTP` → `Destination Shelter Manager verifies blankets & generates 6-digit OTP` → `Shelter shares OTP directly` → `Assigned Volunteer enters OTP & atomically completes delivery`) while preserving DynamoDB single-table invariants, `/warmbridge/production/otp-hmac-secret`, Cognito RBAC, and Razorpay ledger isolation.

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
