# Deployment

**Status (`WB-CLOUD-P2`, 19 Dec 2026): Complete AWS SAM infrastructure locally prepared and validated (`infra/template.yaml`, `apps/api/src/config/ssmSecrets.ts`, `apps/api/src/scripts/bootstrapSuperAdmin.ts`). Phase 3 live AWS resource provisioning and Phase 4+ live integration remain `NOT RUN`.**

---

## 1. Serverless Infrastructure Prepared (`infra/template.yaml`)
- **API Gateway HTTP API (`WarmBridgeHttpApi`):** Payload format `2.0`, preserving `GET /health` alongside `$default` (`ApiCatchAll`) forwarding all Express routes (`POST /payments/webhook` raw-body bytes included). CORS is enforced cleanly inside Express via `APP_ORIGIN` (`https://warmbridge-weld.vercel.app,http://localhost:3000`).
- **AWS Lambda (`WarmBridgeApiFunction`):** `nodejs22.x`, `x86_64`, `256 MB`, `15s` timeout, `Handler: lambda.handler` (`@codegenie/serverless-express@4.17.1`), bundled with `esbuild` (`CJS`, minified) into `.aws-sam/build/WarmBridgeApiFunction/lambda.js` (`~2.23 MB`). Logs structured JSON to `WarmBridgeApiLogGroup` (`7`-day retention).
- **Amazon Cognito (`WarmBridgeUserPool` & `WarmBridgeUserPoolClient`):** Email signup/verification (`COGNITO_DEFAULT`), password recovery email code, SRP public SPA client (`GenerateSecret: false`, `ALLOW_USER_SRP_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`, `PreventUserExistenceErrors: ENABLED`), zero SMS MFA or paid security tiers.
- **Amazon DynamoDB (`WarmBridgeTable`):** Single-table design (`PK`, `SK`, `GSI1`–`GSI3` `ALL` projection), `PAY_PER_REQUEST`, `expiresAtEpochSec` TTL, `DeletionProtectionEnabled: true`, `DeletionPolicy: Retain`, zero paid PITR.
- **Private S3 Uploads (`WarmBridgeEvidenceBucket`):** All 4 public access blocks enabled, `SSEAlgorithm: AES256`, HTTPS-only bucket policy, presigned `PUT`/`GET`/`HEAD` CORS locked to `AllowedOrigins`.
- **Standard SSM Secrets (`SSM_PARAM_PREFIX`):** `apps/api/src/config/ssmSecrets.ts` retrieves `/warmbridge/<env>/{invite-hmac-secret,otp-hmac-secret,razorpay-key-id,razorpay-key-secret,razorpay-webhook-secret}` once on Lambda cold start at `$0/month` SSM tier cost, keeping plaintext secrets out of templates, outputs, and logs.

## 2. Frontend & Vercel Alignment
- Frontend env vars (`NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_AWS_REGION`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `NEXT_PUBLIC_WEBSOCKET_URL`) match the existing backend configuration and WebSocket stack output. OpenFreeMap Liberty requires no map API key.
- Production builds never fall back silently to `http://localhost:4000` when `NEXT_PUBLIC_API_BASE_URL` is absent (`apps/web/src/lib/env.ts`), surfacing `"Backend not connected yet"` cleanly until Phase 3 outputs are wired into Vercel.

## 3. Pending Phase 3 & Phase 4+ Execution
- Manual human execution of [AWS_RUNBOOK.md](AWS_RUNBOOK.md) (changeset review -> deploy `warmbridge-dev` -> populate SSM `SecureString` secrets -> `bootstrapSuperAdmin.ts` -> Vercel env redeploy -> Razorpay Test Mode webhook registration -> live E2E smoke -> Node.js `22.x` cloud verification).
