# AI HANDOFF - WarmBridge
Updated: 19 Dec 2026 ~14:18 IST; Agent: Antigravity; Phase/task: WB-CLOUD-P3-HOTFIX-01; status: HOTFIX PREPARED & VALIDATED LOCALLY (awaiting human manual SAM changeset update on warmbridge-dev).

## Goal / acceptance
Resolve confirmed live AWS error on `warmbridge-dev` (`CREATE_COMPLETE` at `ef09a49`, live `GET /health` HTTP `500`, CloudWatch `AccessDeniedException: not authorized to perform ssm:GetParametersByPath on resource ...:parameter/warmbridge/production`) without running AWS-mutating commands.

## Completed
- **SSM IAM Policy Fix ([infra/template.yaml](infra/template.yaml)):** Replaced `StandardSsmSecretRead` (`parameter/${AppPrefix}/${EnvironmentName}/*` only) with two narrowly scoped statements:
  1. `StandardSsmParentPathRead`: `ssm:GetParametersByPath` on exact requested parent ARN `arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}:parameter/${AppPrefix}/${EnvironmentName}`.
  2. `StandardSsmChildParametersRead`: `ssm:GetParametersByPath` + `ssm:GetParameters` on `parameter/${AppPrefix}/${EnvironmentName}/*`.
- **Regression Coverage ([apps/api/tests/infra.test.ts](apps/api/tests/infra.test.ts)):** Verifies parent path authorization, separate child parameter statement, and exclusion of `ssm:*` / `Resource: "*"` / unrelated SSM paths.

## Remaining Live Checks (Human Execution Only)
1. Deploy updated IAM changeset to `warmbridge-dev` in `ap-south-1` (`--no-execute-changeset` -> `describe-change-set` -> `execute-change-set`).
2. Re-test live `GET /health` -> confirm HTTP `200` and clean CloudWatch logs (no `AccessDeniedException`).
3. Verify unauthenticated `/me/memberships` fails closed (`401`), inspect DynamoDB/Cognito/S3 resources, configure Standard SSM secrets (`Step 11`), bootstrap `SUPER_ADMIN`, wire Vercel & Razorpay webhook (`Step 12`), and run live E2E checks (`Step 13`).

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
