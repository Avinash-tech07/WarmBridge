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

## Pending Verification & Prerequisites
- Live AWS deployment (`WB-P3-T07`) remains gated on **human approval**, **AWS promotional credit eligibility confirmation**, and **cost review**, using a human-reviewed CloudFormation changeset (`--no-execute-changeset` first; see exact commands in [AWS_RUNBOOK.md](AWS_RUNBOOK.md)).
- Node.js 22 exact runtime execution (`NOT RUN` locally; local Node is `v24.22.1`, Docker daemon unavailable so `sam local invoke` was not run).
- AWS write/deployment permissions, Vercel frontend hosting eligibility/limits, and Razorpay Test Mode credentials remain **pending verification**.

## Rollback & Release Safety
- Retain prior known-good Git commit and `.aws-sam/build/template.yaml`; inspect CloudFormation changesets before execution and stack events before any destructive delete.
- Keep resource IDs/URLs out of committed source; inspect staged files and history for secrets before public release.
