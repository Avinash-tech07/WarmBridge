# WarmBridge Infrastructure (`infra/`)

Complete AWS SAM infrastructure for WarmBridge (`WB-CLOUD-P2` locally prepared; **Phase 3 live deployment not yet executed**).

## Resources Defined in [template.yaml](template.yaml)
- **`WarmBridgeHttpApi` (`AWS::Serverless::HttpApi`):** Payload format `2.0`, explicit `GET /health` + `$default` (`ApiCatchAll`) catch-all route forwarding all Express endpoints cleanly (CORS handled in Express via `APP_ORIGIN`).
- **`WarmBridgeApiFunction` (`AWS::Serverless::Function`):** `nodejs22.x`, `x86_64`, `256 MB`, `15s` timeout, `Handler: lambda.handler`, `esbuild` CJS bundle (`SSM_PARAM_PREFIX` + IAM scoped strictly to logs, `WarmBridgeTable` + `/index/*` without `Scan`, S3 `/evidence/*`, and Standard SSM `/<prefix>/<env>/*`).
- **`WarmBridgeApiLogGroup` (`AWS::Logs::LogGroup`):** Structured JSON logs with `7`-day retention.
- **`WarmBridgeUserPool` & `WarmBridgeUserPoolClient`:** Email verification + forgot-password flow, public SPA SRP client (`GenerateSecret: false`, `ALLOW_USER_SRP_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`, zero paid SMS MFA/Advanced Security).
- **`WarmBridgeTable` (`AWS::DynamoDB::Table`):** `PAY_PER_REQUEST`, `PK`/`SK` + `GSI1`–`GSI3`, TTL `expiresAtEpochSec`, `DeletionProtectionEnabled: true`, `DeletionPolicy: Retain`.
- **`WarmBridgeEvidenceBucket` & `BucketPolicy`:** All 4 public access blocks enabled, `SSEAlgorithm: AES256`, HTTPS-only enforcement, presigned `PUT`/`GET`/`HEAD` CORS locked to `AllowedOrigins`.

## Local Validation & Build
```powershell
$env:SAM_CLI_TELEMETRY = "0"
$env:PATH = "$PWD\node_modules\.bin;$env:PATH"
sam validate --lint --template-file infra/template.yaml --region ap-south-1
sam build --template-file infra/template.yaml --build-dir .aws-sam/build
```

See [docs/AWS_RUNBOOK.md](../docs/AWS_RUNBOOK.md) for the exact step-by-step manual deployment, SSM secret setup, `bootstrapSuperAdmin.ts`, verification, and cleanup instructions.
