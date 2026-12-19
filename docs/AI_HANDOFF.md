# AI HANDOFF - WarmBridge
Updated: 19 Dec 2026 ~16:18 IST; Agent: Antigravity; Phase/task: WB-P0-CRITICAL-HOTFIX; status: COMPLETE (frontend session persistence, login recovery & Super Admin UI verified locally and pushed to origin/main for Vercel deployment).

## Goal / acceptance
Resolve three P0 production issues on `https://warmbridge-weld.vercel.app/` without modifying inventory, OTP, Razorpay payment logic, or AWS infrastructure:
1. Authenticated session dropping / redirecting to `/login` on route changes, address-bar deep links, or hard refreshes.
2. Repeated sign-in failing with `"Unable to sign in — Authentication request could not be completed. Please try again."` for confirmed Cognito users.
3. Bootstrapped `SUPER_ADMIN` seeing only Donor / Volunteer / NGO-application cards on `/welcome` without an obvious Super Admin dashboard or NGO application approval panel.

## Root Causes & Fixes Implemented
- **Login Retry & Token Storage ([apps/web/src/lib/cognito-auth.ts](../apps/web/src/lib/cognito-auth.ts)):**
  - `amazon-cognito-identity-js@10.0.3` throws `UserAlreadyAuthenticatedException` whenever `LastAuthUser`/session tokens remain in `localStorage` across a redirect to `/login`; `mapCognitoError` fell through to the generic `"Authentication request could not be completed"` error.
  - Added dynamic `localStorage` adapter binding, pre-sign-in session cleanup + single retry on `UserAlreadyAuthenticatedException` / `SignInRestartRequiredException`, explicit error mappings, and `refreshSession()` (`forceRefresh: true`) fallback in `getValidSession()`.
- **Session Persistence Across Routes & Refreshes ([apps/web/src/components/auth/auth-session-provider.tsx](../apps/web/src/components/auth/auth-session-provider.tsx), [session-header.tsx](../apps/web/src/components/auth/session-header.tsx), [session.ts](../apps/web/src/lib/session.ts), [api-client.ts](../apps/web/src/lib/api-client.ts)):**
  - Added root `AuthSessionProvider` caching verified sessions with single-flight restoration, transient cold-start retry, and cross-tab `storage` sync.
  - Raised `DEFAULT_TIMEOUT_MS` from `5000ms` to `15000ms` for Lambda cold starts, attempted `refreshSession()` once before treating `401` as expired, preserved Cognito credentials across `403`/`500`/`NETWORK_ERROR`, and preserved safe `?next=` deep-link targets.
- **Super Admin Dashboard & NGO Review UX ([login/page.tsx](../apps/web/src/app/login/page.tsx), [welcome/page.tsx](../apps/web/src/app/welcome/page.tsx), [admin/*](../apps/web/src/app/admin/page.tsx)):**
  - Routed active `SUPER_ADMIN` logins straight to `/admin` (unless `?next=` overrides), added a prominent **Super Admin Control Panel** card + clickable workspace launch links on `/welcome`, clarified account signup vs. NGO application submission, added `SuperAdminSidebar` to `/admin/applications/[orgId]`, fixed the non-admin spinner bug, and added `session.status === "error"` retry states across all `/admin/*` pages.

## Verification Status
- `npm run typecheck`, `npm run lint`, `npm run test` (**`75/75`**: `33` web + `42` api across `10` Vitest suites), `npm run build` (`56` Next.js routes), and local `next start` HTTP `200` + headless Chrome DOM checks (`1440px` / `390px`) all passed after the final edit.
- Read-only live AWS API checks (`https://wz34gnbac9.execute-api.ap-south-1.amazonaws.com`): `GET /health` -> `200 ok`, `OPTIONS` CORS preflight for `https://warmbridge-weld.vercel.app` -> valid headers, unauth `/me/memberships` & `/auth/profile-sync` -> `401`. No AWS infra changes needed.

## Remaining Live Checks (Human Execution)
1. Confirm Vercel builds and promotes the new `main` commit on `https://warmbridge-weld.vercel.app/`.
2. Sign in as the bootstrapped `SUPER_ADMIN` -> confirm landing directly on `/admin`, hard refresh (`F5`) & deep-link `/admin/applications` stay signed in, and test Sign Out -> Sign In again.
3. Have the registered NGO user sign in -> submit NGO application at `/ngo/apply` -> approve in `/admin/applications/[orgId]` -> verify NGO Admin creates an active Collection Centre -> verify NGO eligibility in `/donor/donate-money` and proceed to Razorpay Test Mode testing.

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
