# AWS runbook
**Not executed (no AWS resources provisioned or deployed yet; `WB-P3-T06A` reconciled replacement AWS account migration and revalidated local SAM artifacts on baseline commit `7a1e09c`).**

## Human-Reported Account Migration & Baseline (18 Dec 2026)
- **Migration Summary:** Previous AWS account credits were exhausted. Customer verification completed for a replacement AWS account; no deployment or cloud resource creation was performed during migration.
- **Local CLI Tools:** AWS CLI `2.44.2`, AWS SAM CLI `1.175.0`, configured profile `warmbridge`, target region **`ap-south-1` (Mumbai)**.
- **Plan & Credits (Human-Reported):** AWS Free Plan **`FREE` / `ACTIVE`** (reported expiration **`2027-06-18 UTC`**); displayed remaining credits **`USD 100`**. **No paid plan upgrade authorized.**
- **Pending Credit Eligibility Confirmation:** Promotional credit eligibility for a previous AWS customer still requires explicit AWS confirmation before assuming `$100` credit coverage.
- **Human-Reported Preflight:** STS authentication succeeded, and read-only preflight passed for **Lambda, S3, CloudFormation, DynamoDB, Cognito, API Gateway, and CloudWatch** (all returned empty resource lists or equivalent empty output).
- **Security Risk — Temporary Root CLI Workflow:** Human was instructed to log out of the temporary root CLI session before agent work. Root holds unrestricted account-wide permissions; never store Root credentials/ARNs/tokens/login URLs in repo or agent context, keep MFA enabled on Root, and transition to least-privilege IAM deployment credentials before ongoing deployments.
- **Still Unverified (Do Not Claim Verified):** Actual IAM write/create/deployment permissions, live `warmbridge-dev` deployment (`WB-P3-T07`), `ap-south-1` Node.js 22 Lambda runtime compatibility, CloudFront restriction status, live billing/budget alert setup, and AWS promotional credit eligibility.

## Deployment Approval Gate
- Live deployment (`WB-P3-T07`) remains gated on **explicit human approval**, **AWS promotional credit eligibility confirmation**, and **cost review**.

## Cost Drivers & Guardrails
- **Expected Cost Drivers (Health Path):** Lambda invocations and duration (`256 MB`, `10s` timeout), API Gateway HTTP API requests (`$default` stage), CloudWatch Logs ingestion and 7-day retention (`WarmBridgeApiLogGroup`), SAM deployment artifact S3 storage (separate from future application S3 uploads), and outbound data transfer.
- **Do not guarantee zero cost** and do not assume the AWS Free Plan covers every deployment operation. Verify Free Plan eligibility, credit applicability, deployment permissions, and current AWS pricing before deploying.
- **Security Guardrails:** Application Lambda role is scoped strictly to `logs:CreateLogStream` and `logs:PutLogEvents` on `WarmBridgeApiLogGroup.Arn` (no admin permissions). No DynamoDB, Cognito, application S3, CloudFront, NAT Gateway, RDS, EC2, VPC, or provisioned concurrency is included in `WB-P3-T06`.

## Proposed Human Deployment Runbook (`WB-P3-T07`: Stack `warmbridge-dev`, Region `ap-south-1`)
Execute only after human review of `infra/template.yaml` and cost/eligibility checks:

```powershell
# 1. Verify profile identity and target region (ap-south-1)
aws sts get-caller-identity --profile warmbridge --region ap-south-1
aws configure get region --profile warmbridge

# 2. Validate and build locally (from repository root D:\WarmBridge)
$env:SAM_CLI_TELEMETRY = "0"
$env:PATH = "$PWD\node_modules\.bin;$env:PATH"
sam validate --template-file infra/template.yaml --region ap-south-1
sam build --template-file infra/template.yaml --build-dir .aws-sam/build

# 3. Create CloudFormation changeset WITHOUT executing (review before applying)
sam deploy `
  --template-file .aws-sam/build/template.yaml `
  --stack-name warmbridge-dev `
  --region ap-south-1 `
  --profile warmbridge `
  --resolve-s3 `
  --capabilities CAPABILITY_IAM `
  --no-execute-changeset `
  --parameter-overrides EnvironmentName=production AllowedOrigin=http://localhost:3000

# 4. Inspect the created changeset (replace <CHANGE_SET_NAME_OR_ARN> from step 3 output)
aws cloudformation describe-change-set `
  --stack-name warmbridge-dev `
  --change-set-name <CHANGE_SET_NAME_OR_ARN> `
  --region ap-south-1 `
  --profile warmbridge

# 5. Only after human approval, execute the reviewed changeset
aws cloudformation execute-change-set `
  --stack-name warmbridge-dev `
  --change-set-name <CHANGE_SET_NAME_OR_ARN> `
  --region ap-south-1 `
  --profile warmbridge

aws cloudformation wait stack-create-complete `
  --stack-name warmbridge-dev `
  --region ap-south-1 `
  --profile warmbridge
```

### Parameter Notes
- `EnvironmentName`: `production` (or `development`/`staging`) sets `NODE_ENV` on Lambda.
- `AllowedOrigin`: defaults to `http://localhost:3000`; override with the approved frontend origin (`https://...`) once frontend deployment is ready.

### Post-Deploy Verification (Human-Executed)
```powershell
# 6. Retrieve ApiBaseUrl and HealthEndpointUrl outputs
$outputs = aws cloudformation describe-stacks `
  --stack-name warmbridge-dev `
  --region ap-south-1 `
  --profile warmbridge `
  --query "Stacks[0].Outputs" | ConvertFrom-Json
$outputs | Format-Table OutputKey, OutputValue -AutoSize

# 7. Live HTTPS smoke test (use HealthEndpointUrl from step 6)
$healthUrl = ($outputs | Where-Object OutputKey -eq "HealthEndpointUrl").OutputValue
Invoke-RestMethod -Uri $healthUrl -Method Get

# 8. Inspect CloudWatch logs (replace <LOG_GROUP_NAME> from WarmBridgeApiLogGroup resource)
$logGroup = aws cloudformation describe-stack-resource `
  --stack-name warmbridge-dev `
  --logical-resource-id WarmBridgeApiLogGroup `
  --region ap-south-1 `
  --profile warmbridge `
  --query "StackResourceDetail.PhysicalResourceId" `
  --output text
aws logs tail $logGroup --since 15m --region ap-south-1 --profile warmbridge
```

### Rollback & Cleanup Instructions
- **Rollback:** Retain the prior known-good Git commit and `.aws-sam/build/template.yaml`; for failed updates, CloudFormation rolls back automatically (`rollback-stack` / redeploy previous commit after review). If initial stack creation stops in `ROLLBACK_COMPLETE` or `CREATE_FAILED`, inspect events (`aws cloudformation describe-stack-events --stack-name warmbridge-dev ...`) before deleting and re-creating.
- **Stack Cleanup:**
  ```powershell
  sam delete --stack-name warmbridge-dev --region ap-south-1 --profile warmbridge
  ```
- **SAM Artifact Bucket & Residual Log Cleanup:** `sam deploy --resolve-s3` creates a SAM-managed deployment S3 bucket (`aws-sam-cli-managed-default-samclisourcebucket-*`). Empty and delete that bucket (and verify `WarmBridgeApiLogGroup` deletion) only after human approval when tearing down the environment.

## Later Phase Sequence (Updated `WB-P10-T01` Post-Phase-10 Readiness Audit)
After Phase 10 pre-cloud completion:
1. **`WB-P3-T07` First Health Path Deploy:** Verify promotional credits + IAM permissions, run reviewed changeset for current `infra/template.yaml` (`GET /health` only), confirm CloudWatch logs & Node.js 22 execution.
2. **Budget Alerts:** Configure AWS Budgets zero-spend / low-threshold alert in `ap-south-1` / billing console.
3. **Core Data & Auth Resources (Currently Missing from `infra/template.yaml`):**
   - **Amazon Cognito (`AWS::Cognito::UserPool` + `AWS::Cognito::UserPoolClient`):** SRP auth enabled, verified email attribute, explicit `aws.cognito.signin.user.admin` scope for server-side `GetUser`.
   - **DynamoDB (`AWS::DynamoDB::Table` `WarmBridgeTable`):** String `PK`/`SK`, `GSI1` (`GSI1PK`/`GSI1SK`), `GSI2` (`GSI2PK`/`GSI2SK`), `GSI3` (`GSI3PK`/`GSI3SK`) all with `ProjectionType: ALL`, on-demand capacity (or minimal provisioned within Free Plan), TTL attribute `expiresAtEpochSec`.
   - **Private S3 Uploads (`AWS::S3::Bucket`):** `BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets` all `true`, SSE enabled, lifecycle/CORS restricted to browser presigned `PUT` from `APP_ORIGIN`.
4. **Expand `infra/template.yaml` from Health-Only to Full Express Backend (Gap Audit Finding):**
   - **API Gateway Route Gap:** `infra/template.yaml` currently defines ONLY `GET /health` (`Events.HealthCheck`). Update `Events` to forward all backend API paths (`$default` or `ANY /{proxy+}` + `GET /health`, `PayloadFormatVersion: "2.0"`) to `WarmBridgeApiFunction`, keeping CORS inside Express (`APP_ORIGIN`) with no duplicate API Gateway CORS block.
   - **Lambda IAM Policy Gap:** Currently grants ONLY `logs:CreateLogStream` and `logs:PutLogEvents`. Add least-privilege IAM statements for `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `DeleteItem`, `Query`, `BatchGetItem`, `TransactWriteItems` scoped to `WarmBridgeTable` and its `/index/*`, plus `s3:PutObject`, `GetObject`, `HeadObject` scoped to `${UploadBucket.Arn}/uploads/*`.
   - **Lambda Environment Variable Gap:** Currently sets ONLY `NODE_ENV` and `APP_ORIGIN`. Wire `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `DYNAMODB_TABLE_NAME`, `UPLOAD_BUCKET_NAME`, `INVITE_HMAC_SECRET`, `OTP_HMAC_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` (Lambda sets `AWS_REGION` automatically). Never commit real secret values to Git (`resolve`/SSM SecureString or `--no-echo` SAM parameters).
5. **`SUPER_ADMIN` Bootstrap & Provider Wiring:**
   - Create & verify initial admin Cognito account (`sub`), write `ORG#PLATFORM` / `MEMBER#<sub...>` + `AuditEvent` via restricted admin CLI/runbook step.
   - Configure Vercel production env vars (`NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_AWS_REGION`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`) and set Lambda `APP_ORIGIN=https://warmbridge-weld.vercel.app`.
   - Register Razorpay Test Mode webhook URL (`<ApiBaseUrl>/payments/webhook`) with matching `RAZORPAY_WEBHOOK_SECRET`.
6. **Live E2E Verification, Recording & Approved Cleanup.**

Official docs: https://docs.aws.amazon.com/lambda/ ; https://docs.aws.amazon.com/apigateway/ ; https://docs.aws.amazon.com/cognito/ ; https://docs.aws.amazon.com/amazondynamodb/ ; https://docs.aws.amazon.com/AmazonS3/latest/userguide/ ; https://docs.aws.amazon.com/serverless-application-model/ ; https://aws.amazon.com/pricing/ .
