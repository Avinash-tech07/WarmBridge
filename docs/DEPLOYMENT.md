# Deployment
**Status: Not deployed (`WB-P3-T06A` reconciled replacement AWS account migration and revalidated local SAM artifacts on baseline commit `7a1e09c`; live AWS deployment `WB-P3-T07` is `NOT RUN`).**

## Topology, Migration Baseline & Packaging (`WB-P3-T06` / `WB-P3-T06A`)
- **Replacement AWS Account Baseline (Human-Reported, 18 Dec 2026):** Profile `warmbridge`, region `ap-south-1`, AWS Free Plan `FREE` / `ACTIVE` (reported expiration `2027-06-18 UTC`), displayed `USD 100` credits (**promotional credit eligibility for a previous AWS customer pending AWS confirmation**). STS and read-only preflight across Lambda, S3, CloudFormation, DynamoDB, Cognito, API Gateway, and CloudWatch returned empty resource lists.
- **Prepared for AWS (`infra/template.yaml`, stack `warmbridge-dev`, region `ap-south-1`):**
  - `AWS::Serverless::HttpApi` (`WarmBridgeHttpApi`, payload format `2.0`, explicit unauthenticated `GET /health` route only).
  - `AWS::Serverless::Function` (`WarmBridgeApiFunction`, `nodejs22.x`, `x86_64`, `256 MB`, `10s` timeout, `Handler: lambda.handler`, `APP_ORIGIN` parameterized via `AllowedOrigin`).
  - `AWS::Logs::LogGroup` (`WarmBridgeApiLogGroup`, `7` days retention, JSON logs, least-privilege log policy).
- **Lambda Adapter:** `apps/api/src/lambda.ts` wraps `createApp()` from `apps/api/src/app.ts` using `@codegenie/serverless-express@4.17.1` (`AWS_API_GATEWAY_V2`, `respondWithErrors: false`), preserving `requestIdMiddleware`, restricted CORS, `/health`, and centralized JSON error handling without starting an HTTP listener.
- **SAM Build Strategy:** `Metadata.BuildMethod: esbuild` (`Target: node22`, `Format: cjs`, `Minify: true`) bundles `apps/api/src/lambda.ts` into a single `lambda.js` file (`901,747` bytes in `.aws-sam/build/WarmBridgeApiFunction/lambda.js`). No `samconfig` files, `apps/web/`, `design-references/`, `.env` files, or dev-only dependencies are packaged.
- **SAM Artifact Storage:** Separate SAM-managed deployment S3 bucket (`--resolve-s3`) for CloudFormation upload artifacts, distinct from future application upload S3 storage.

## Pending Verification & Post-Phase-10 AWS Deployment Gaps (`WB-P10-T01` Audit)
- Live AWS deployment (`WB-P3-T07`) remains gated on **human approval**, **AWS promotional credit eligibility confirmation**, and **cost review**, using a human-reviewed CloudFormation changeset (`--no-execute-changeset` first; see exact commands in [AWS_RUNBOOK.md](AWS_RUNBOOK.md)).
- Node.js 22 exact runtime execution (`NOT RUN` locally; local Node is `v24.22.1`, Docker daemon unavailable so `sam local invoke` was not run).
- **Specific Cloud Readiness Gaps (Current `infra/template.yaml` vs. Full Phase 4–9 Express Backend):**
  1. **Routes:** `infra/template.yaml` currently mounts **only `GET /health`**. Full API deployment requires `$default` / `ANY /{proxy+}` HTTP API v2 integration to `WarmBridgeApiFunction` so all `/auth/*`, `/me/*`, `/uploads/*`, `/organisations/*`, `/admin/*`, `/public/centres`, `/memberships/*`, `/volunteer-applications/*`, `/donations/*`, `/centres/*`, `/inventory/*`, `/shelter-requests/*`, `/allocations/*`, `/pickups/*`, `/deliveries/*`, `/payments/*`, `/analytics/*`, and `/audit-events` routes are reachable.
  2. **Missing AWS Resources:** Cognito User Pool + App Client (`aws.cognito.signin.user.admin` scope), DynamoDB `WarmBridgeTable` (`PK`/`SK` + `GSI1`–`GSI3` + `expiresAtEpochSec` TTL), private S3 evidence bucket (public access blocked, restricted CORS for presigned PUT), and restricted `SUPER_ADMIN` bootstrap item.
  3. **Missing Lambda Permissions & Env Vars:** `WarmBridgeApiFunction` policy currently permits CloudWatch Logs only (`dynamodb:*` on `WarmBridgeTable` and `s3:PutObject/GetObject/HeadObject` on upload prefix must be added), and Lambda environment variables must supply `COGNITO_*`, `DYNAMODB_TABLE_NAME`, `UPLOAD_BUCKET_NAME`, `INVITE_HMAC_SECRET`, `OTP_HMAC_SECRET`, and `RAZORPAY_*` Test Mode values (plus `APP_ORIGIN=https://warmbridge-weld.vercel.app`).
  4. **Frontend & Provider Wiring:** Vercel (`https://warmbridge-weld.vercel.app/`) publicly serves HTTP `200` on `/` and `/centres`, but `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_COGNITO_*`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`, and Razorpay Test Mode webhook registration remain pending until AWS deployment completes.

## Rollback & Release Safety
- Retain prior known-good Git commit and `.aws-sam/build/template.yaml`; inspect CloudFormation changesets before execution and stack events before any destructive delete.
- Keep resource IDs/URLs out of committed source; inspect staged files and history for secrets before public release.
