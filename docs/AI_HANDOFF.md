# AI HANDOFF - WarmBridge
Updated: 19 Dec 2026 ~17:35 IST; Agent: Antigravity; Phase/task: WB-P0-FINAL-AUTH-DASHBOARD-FIX; status: COMPLETE (pushed to origin/main for Vercel auto-deploy; zero AWS backend edits needed).

## Goal / acceptance
Resolve remaining production issues on `https://warmbridge-weld.vercel.app/` without touching AWS deployment or breaking Razorpay Test Mode checkout:
1. Preserve valid Cognito session across manual URL navigation, hard refresh, deep links, and browser back/forward.
2. Ensure `ACTIVE` `SUPER_ADMIN` gets full `/admin` governance, NGO approvals, organisation management, and audit navigation.
3. Ensure approved `NGO_ADMIN` gets dedicated `/ngo/overview` + `/ngo/centres` and operations without mixing Donor actions, with clean multi-role switching via `/workspaces`.
4. Enforce Donor, `NGO_ADMIN`, and `SUPER_ADMIN` permissions across frontend navigation and backend RBAC.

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
