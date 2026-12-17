# Progress
Updated: 17 Dec 2026 ~21:50 IST.
Current: Phase 3 / `WB-P3-T06` / DONE (pending human review/commit) — AWS SAM Health Path prepared and locally validated; **not deployed**.
Completed:
- Foundation milestones committed on `main`: Phase 1 (`858ee44`), Phase 2 (`65258dc`), `WB-P3-T01`/`T02`/`T02A`/`T03`/`T05` (`2d2447d`).
- `WB-P3-T06` (AWS SAM Health Path Preparation):
  - Installed `@codegenie/serverless-express@4.17.1` (`engines.node: ">=18"`, avoiding `5.0.0` which requires Node `>=24`) and `@types/aws-lambda@8.10.165` into `@warmbridge/api`, updating shared `package-lock.json`.
  - Implemented `apps/api/src/lambda.ts` reusing `createApp()` from `app.ts` with `AWS_API_GATEWAY_V2` payload format 2.0, `respondWithErrors: false`, and zero local HTTP listener.
  - Authored `infra/template.yaml` (`AWS::Serverless::HttpApi`, `AWS::Serverless::Function` `nodejs22.x` `x86_64` `256 MB` `10s`, explicit unauthenticated `GET /health` route, `AWS::Logs::LogGroup` 7-day retention, least-privilege log policy, `ApiBaseUrl` & `HealthEndpointUrl` outputs, parameterized `AllowedOrigin` & `EnvironmentName`, `BuildMethod: esbuild` targeting `node22`).
  - Added `apps/api/tests/lambda.test.ts` (3 API Gateway HTTP API v2 tests) alongside existing 4 tests in `tests/health.test.ts`.
  - Documented human deployment runbook, cost drivers, security risk, and cleanup/rollback in [infra/README.md](../infra/README.md), [AWS_RUNBOOK.md](AWS_RUNBOOK.md), [DEPLOYMENT.md](DEPLOYMENT.md), and [DECISIONS.md](DECISIONS.md).
Verification results (17 Dec 2026, post-final code edit):
- `npm install`: PASS (added 2 packages, shared `package-lock.json` updated).
- `npm run typecheck:api`: PASS.
- `npm run lint:api`: PASS.
- `npm run test:api`: PASS (`2` test files, `7/7` tests passed: `4` Express + `3` Lambda adapter).
- `npm run build:api`: PASS (`tsc -p tsconfig.build.json`).
- `npm audit --omit=dev`: PASS (`found 0 vulnerabilities`).
- `sam validate --template-file infra/template.yaml --region ap-south-1`: PASS (`SAM_CLI_TELEMETRY=0`).
- `sam build --template-file infra/template.yaml --build-dir .aws-sam/build`: PASS (`NodejsNpmEsbuildBuilder:EsbuildBundle`, artifact `.aws-sam/build/WarmBridgeApiFunction/lambda.js`, `901,747` bytes; verified no `node_modules`, `apps/web`, `design-references`, or `.env` included).
- Direct artifact Node invocation (`.aws-sam/build/WarmBridgeApiFunction/lambda.js`): PASS (`200`, `http://localhost:3000` CORS header, `{"data":{"status":"ok","timestamp":...}}`).
- **Node.js 22 runtime execution — NOT RUN** (local machine runs Node.js `v24.22.1`; Docker daemon unavailable so `sam local invoke` was not run).
- **Live AWS deployment — NOT RUN** (no AWS credentials accessed; no cloud resources created).
Remaining blockers / pending checks:
- Live deployment (`WB-P3-T07`) and IAM permission/budget verification in `ap-south-1`.
- Temporary Root auth security risk documented in [AWS_RUNBOOK.md](AWS_RUNBOOK.md).
- Vercel hosting eligibility and Razorpay Test Mode account verification remain pending.
Next action: Human review & commit of `WB-P3-T06`, then **WB-P3-T07: First Live AWS Deployment** (changeset review + live `/health` verification; do not start automatically).
