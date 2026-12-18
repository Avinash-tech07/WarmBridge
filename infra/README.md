# WarmBridge Infrastructure (`infra/`)

AWS SAM infrastructure for WarmBridge (`WB-P3-T06` prepared; `WB-P3-T06A` account migration reconciled on baseline commit `7a1e09c`; **not yet deployed**, awaiting `WB-P3-T07` approval and credit eligibility confirmation).

## Local Packaging Status (`WB-P3-T06A`)
- Verified `sam validate --lint --template-file infra/template.yaml --region ap-south-1` and `sam build` (`lambda.js`, `901,747` bytes).
- Confirmed zero `samconfig` files and zero hardcoded account IDs/ARNs/URLs in `infra/`.

## Current Template (`infra/template.yaml`)
- **Stack Name (Proposed):** `warmbridge-dev`
- **Target Region:** `ap-south-1` (Mumbai)
- **Resources Defined:**
  - `WarmBridgeHttpApi` (`AWS::Serverless::HttpApi`, `FailOnWarnings: true`, no duplicate CORS config—Express handles restricted CORS via `APP_ORIGIN`)
  - `WarmBridgeApiFunction` (`AWS::Serverless::Function`, `Runtime: nodejs22.x`, `Architectures: [x86_64]`, `MemorySize: 256`, `Timeout: 10`, `Handler: lambda.handler`, explicit unauthenticated `GET /health` route with `PayloadFormatVersion: "2.0"`)
  - `WarmBridgeApiLogGroup` (`AWS::Logs::LogGroup`, `RetentionInDays: 7`, `LogFormat: JSON`) with least-privilege execution policy (`logs:CreateLogStream`, `logs:PutLogEvents` scoped to `WarmBridgeApiLogGroup.Arn` only)
- **Outputs:** `ApiBaseUrl`, `HealthEndpointUrl`

## Build & Packaging Approach
- Uses SAM `Metadata.BuildMethod: esbuild` (`Target: node22`, `Format: cjs`, `Minify: true`, `Sourcemap: false`, `EntryPoints: [src/lambda.ts]`).
- Produces a single self-contained `.aws-sam/build/WarmBridgeApiFunction/lambda.js` (`~902 KB`) matching `Handler: lambda.handler`, excluding `apps/web`, `design-references/`, `.env` files, dev dependencies, and Windows-only artifacts.
- **Note for npm workspaces:** Ensure root `node_modules\.bin` is on `PATH` when running `sam build` locally so SAM locates `esbuild`, and set `SAM_CLI_TELEMETRY=0`.
- **SAM Deployment Bucket:** Deployment via `sam deploy --resolve-s3` creates/uses a separate SAM deployment artifact S3 bucket (distinct from future application upload S3 storage).

See [docs/AWS_RUNBOOK.md](../docs/AWS_RUNBOOK.md) and [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md) for human-executed deployment, verification, rollback, and cleanup commands.
