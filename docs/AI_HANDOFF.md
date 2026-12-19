# AI HANDOFF - WarmBridge
Updated: 19 Dec 2026 ~16:45 IST; Agent: Antigravity; Phase/task: WB-P0-PAY-ORDER-FIX-01; status: COMPLETE (pushed to origin/main for Vercel auto-deploy; zero AWS Lambda edits needed).

## Goal / acceptance
Resolve live `"Checkout Notice: organisationId must be a string."` failure on `https://warmbridge-weld.vercel.app/donor/donate-money` when initiating a Razorpay Test Mode donation order (`POST /payments/orders`).

## Exact Root Cause & Fix
- **Root cause:** `GET /public/centres` returned a valid string `organisationId`, and `<select>`/`selectedOrgId` held the string `organisationId`, **but `createPaymentOrder` / `verifyRazorpayPayment` in `apps/web/src/lib/platform-api.ts` and `apiRequest` in `apps/web/src/lib/api-client.ts` omitted `"Content-Type": "application/json"`**. Browser `fetch()` sent `Content-Type: text/plain;charset=UTF-8`, so Express `express.json()` skipped JSON parsing on `POST /payments/orders`, leaving `body.organisationId === undefined` and triggering `requireNonEmptyString(body.organisationId, "organisationId")` -> `400 VALIDATION_ERROR: organisationId must be a string.`.
- **Fixes implemented:**
  - `apps/web/src/lib/api-client.ts`: defaulted `"Content-Type": "application/json"` whenever `body !== undefined` and no `Content-Type` header is passed.
  - `apps/web/src/lib/platform-api.ts`: added explicit `"Content-Type": "application/json"` + string `organisationId` validation on `createPaymentOrder` / `verifyRazorpayPayment`, plus pure helpers `extractApprovedOrganisationOptions()` and `buildCreatePaymentOrderPayload()`.
  - `apps/web/src/app/donor/donate-money/page.tsx`: wired strict NGO selector validation, refresh preservation, and single-flight/idempotent checkout submission to prevent duplicate orders on repeated clicks.
  - `apps/web/tests/platform.test.ts` & `apps/api/tests/platform.test.ts`: added regression and contract tests covering `Content-Type: application/json`, schema validation, NGO switching, idempotent replay, and physical inventory isolation.

## Verification Status
- `npm run typecheck`, `npm run lint`, `npm run test` (**`77/77`**: `34` web + `43` api across `10` Vitest suites), `npm run build` (`56` Next.js routes), `git diff --check`, and local `/donor/donate-money` `1440px`/`390px` smoke passed after the final code edit.

## Remaining Live Check (Human Execution)
1. Confirm Vercel deployed the new `main` commit on `https://warmbridge-weld.vercel.app/`.
2. Open `/donor/donate-money`, select an approved NGO, choose ₹500 (or ₹1–₹50,000), click **Proceed to Secure Checkout (Test Mode)**, and confirm `POST /payments/orders` succeeds and Razorpay Test Checkout modal opens cleanly without `organisationId must be a string.`.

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
