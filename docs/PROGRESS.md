# Progress
Updated: 19 Dec 2026 ~13:48 IST.
Current: **`WB-CLOUD-P2` COMPLETE LOCALLY** — Complete AWS SAM Infrastructure (`infra/template.yaml`), Standard SSM `SecureString` Secret Loader (`ssmSecrets.ts`), Async Cold-Start Lambda Entrypoint (`lambda.ts`), Verified-Email One-Time `SUPER_ADMIN` Bootstrap (`bootstrapSuperAdmin.ts`), Infrastructure Validation Suite (`tests/infra.test.ts`), and 14-Step Manual Deployment Runbook (`AWS_RUNBOOK.md`, `DEPLOYMENT.md`, `infra/README.md`) prepared and verified locally (`72/72` automated tests + `sam validate --lint` + `sam build` + packaged `lambda.js` smoke).
**Boundary Status:** **Phase 2 locally prepared; Phase 3 actual AWS resources pending human deployment; Phase 4+ live integration pending.**
Completed:
- Committed milestones on `main`: Phase 1 (`858ee44`) .. Phase 10 (`0f31887`), Pre-AWS UI UAT Fixes (`5a21061`).
- `WB-CLOUD-P2` (Complete AWS Infrastructure Preparation):
  - Installed `@aws-sdk/client-ssm@^3.1193.0` into `@warmbridge/api` (`0` production vulnerabilities).
  - Updated [infra/template.yaml](../infra/template.yaml): preserved `GET /health` + added HTTP API `$default` catch-all (`ApiCatchAll`, `PayloadFormatVersion: "2.0"`), `nodejs22.x` Lambda (`256 MB`, `15s`, JSON logs `7d`), Cognito `WarmBridgeUserPool` + public SPA `WarmBridgeUserPoolClient` (`GenerateSecret: false`, `ALLOW_USER_SRP_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`), DynamoDB `WarmBridgeTable` (`PAY_PER_REQUEST`, `PK`/`SK` + `GSI1`–`GSI3`, `expiresAtEpochSec` TTL, `DeletionProtectionEnabled: true`, `DeletionPolicy: Retain`), private S3 `WarmBridgeEvidenceBucket` (public access blocked, `AES256`, HTTPS-only bucket policy, `AllowedOrigins` CORS for presigned PUT), and least-privilege IAM (`dynamodb:GetItem/PutItem/UpdateItem/DeleteItem/BatchGetItem/Query/ConditionCheckItem`, no `Scan`; `s3:PutObject/GetObject` on `/evidence/*`; `ssm:GetParametersByPath/GetParameters` on `/<prefix>/<env>/*`). Excluded EC2, RDS, NAT, LB, CloudFront, Secrets Manager, and SMS MFA.
  - Added `ssmParamPrefix` in [env.ts](../apps/api/src/config/env.ts), Standard SSM cold-start loader [ssmSecrets.ts](../apps/api/src/config/ssmSecrets.ts), async cold-start initialization in [lambda.ts](../apps/api/src/lambda.ts), one-time verified-email [bootstrapSuperAdmin.ts](../apps/api/src/scripts/bootstrapSuperAdmin.ts), and `SSM_PARAM_PREFIX` notes in [.env.example](../.env.example) & [apps/api/.env.example](../apps/api/.env.example).
  - Added `6` focused infrastructure, SSM, cold-start Lambda, and bootstrap tests in [apps/api/tests/infra.test.ts](../apps/api/tests/infra.test.ts).
  - Authored complete 14-step PowerShell deployment, SSM secret injection, bootstrap, Vercel wiring, billing monitoring, and rollback guides in [AWS_RUNBOOK.md](AWS_RUNBOOK.md), [DEPLOYMENT.md](DEPLOYMENT.md), and [infra/README.md](../infra/README.md).
Verification results (19 Dec 2026, Windows 11, Node.js `v24.22.1`, npm `11.19.1`, AWS SAM CLI `1.175.0`):
- `npm run typecheck`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run lint`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run test`: **PASS** (`72/72` total: `@warmbridge/web` `30/30`; `@warmbridge/api` `42/42` across `10` Vitest suites).
- `npm run build`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm audit --omit=dev`: **PASS** (`found 0 vulnerabilities`).
- `sam validate --lint --template-file infra/template.yaml --region ap-south-1` & `sam build --template-file infra/template.yaml --build-dir .aws-sam/build` + packaged `lambda.js` smoke: **PASS**.
Next action: **Phase 3 — Human-Executed AWS Deployment** following [AWS_RUNBOOK.md](AWS_RUNBOOK.md) (changeset review -> deploy `warmbridge-dev` -> configure Standard SSM secrets -> bootstrap `SUPER_ADMIN`), followed by **Phase 4+ Live Integration** (Vercel env redeploy, Razorpay Test Mode webhook, live multi-role E2E smoke).
