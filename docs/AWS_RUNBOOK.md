# AWS runbook
**Not executed.**

## Confirmed Account Info (17 Dec 2026, Owner-Reported)
- **Plan & Credits:** AWS Free Plan active for 6 months; `$100` available credits reported by account owner. **No paid plan upgrade authorized.**
- **Access & Region:** Required core AWS service consoles are accessible. Intended deployment region: **`ap-south-1` (Mumbai)**.
- **Still Unverified:** Actual IAM resource creation permissions (CLI/CloudFormation/SAM/Lambda/API Gateway/Cognito/DynamoDB/S3/CloudWatch), CloudFront restriction status, current `ap-south-1` service quotas/Node.js 22 SAM build compatibility, and live billing/budget alert configuration.

## Guardrails & Provisioning Sequence
Before provisioning: verify IAM identity and resource-creation permissions, billing/budget alerts, CloudFront restriction, and current official runtime/SDK/SAM/pricing docs. No paid resource without cost driver, credit coverage, cleanup, and approval. Budget alert is not a kill switch; check billing regularly. Never share keys/root credentials. Name resources `warmbridge-dev` (prod only if needed).

Sequence:
- **A:** Account & IAM preflight (verify identity and creation permissions; harmless resource only after preflight approval)
- **B:** Cost/budget alerts configured for `$100` credit / Free Plan guardrails
- **C:** Region/naming (`ap-south-1`, `warmbridge-dev`)
- **D:** Cognito User Pool and App Client (enable `aws.cognito.signin.user.admin` scope for `GetUser`), verify login/token
- **E:** DynamoDB single table (`WarmBridgeTable`) and `GSI1`/`GSI2`/`GSI3` per approved model, verify conditional transaction test + restricted auditable `SUPER_ADMIN` bootstrap record
- **F:** Private S3 bucket, block public access and scoped CORS, verify 5 MB JPEG/PNG/PDF presigned upload
- **G:** Lambda (Node.js 22) / API Gateway HTTP API health endpoint
- **H:** CloudWatch short retention, verify request ID and PII/secret redaction
- **I:** SAM validate/build/deploy and smoke test
- **J:** Approved cleanup of unused resources only

Phase 3 may prove minimal Lambda/API health path early after preflight; do not silently reorder security/cost gates. Exact CLI instructions and cost numbers added when account preflight and official docs are checked. No CloudFront, NAT Gateway, RDS, EC2, or similar always-on services.

Official docs: https://docs.aws.amazon.com/lambda/ ; https://docs.aws.amazon.com/apigateway/ ; https://docs.aws.amazon.com/cognito/ ; https://docs.aws.amazon.com/amazondynamodb/ ; https://docs.aws.amazon.com/AmazonS3/latest/userguide/ ; https://docs.aws.amazon.com/serverless-application-model/ ; https://aws.amazon.com/pricing/ .
