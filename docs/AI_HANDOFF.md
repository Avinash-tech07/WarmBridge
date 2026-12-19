# AI HANDOFF - WarmBridge
Updated: 19 Dec 2026 ~13:48 IST; Agent: Antigravity; Phase/task: WB-CLOUD-P2; status: PHASE 2 INFRASTRUCTURE PREPARED LOCALLY (Phase 3 AWS resources & Phase 4+ live integration pending human deployment).

## Goal / acceptance
Prepare complete AWS SAM infrastructure, least-privilege IAM, zero-extra-cost Standard SSM `SecureString` secrets loading, one-time Cognito-verified `SUPER_ADMIN` bootstrap script, local infrastructure validation tests, and exact 14-step PowerShell deployment runbooks — without deploying or accessing AWS credentials.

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
