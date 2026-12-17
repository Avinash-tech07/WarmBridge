# AWS runbook
**Not executed (no AWS resources provisioned or deployed yet; `WB-P3-T06` prepared local SAM template and verified build artifacts only).**

## Confirmed Environment & Account Baseline (17 Dec 2026, Owner-Reported)
- **Local CLI Tools:** AWS CLI `2.44.2`, AWS SAM CLI `1.175.0`, configured profile `warmbridge`, region **`ap-south-1` (Mumbai)**.
- **Plan & Credits:** AWS Free Plan active for 6 months; `$100` available promotional credits reported by account owner. **No paid plan upgrade authorized.**
- **Authentication & Read-Only Checks:** Browser-based authentication and read-only service console checks were performed by the human owner.
- **Security Risk — Temporary Root Authentication:** The human owner explicitly chose **temporary Root authentication** for manually executed AWS operations. Root credentials have unrestricted account-wide permissions (billing, IAM, account closure, and all services). Mitigate by keeping MFA enabled on Root, never creating or storing Root access keys in the repository/local `.env` files/CI, restricting agent sessions from accessing AWS credentials, and migrating manual/SAM deployment operations to a least-privilege IAM user or role before ongoing deployments.
- **Still Unverified:** Actual IAM/deployment permissions (CloudFormation/SAM, Lambda, API Gateway, Cognito, DynamoDB, S3, CloudWatch), CloudFront restriction status, `ap-south-1` Node.js 22 deployment execution, and live billing/budget alert setup.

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

## Later Phase Sequence (Unchanged)
After `WB-P3-T07` proves the health path: B budget alerts → D Cognito (`aws.cognito.signin.user.admin`) → E DynamoDB (`WarmBridgeTable`) + `SUPER_ADMIN` bootstrap → F private S3 → I full SAM deploy → J approved cleanup.

Official docs: https://docs.aws.amazon.com/lambda/ ; https://docs.aws.amazon.com/apigateway/ ; https://docs.aws.amazon.com/cognito/ ; https://docs.aws.amazon.com/amazondynamodb/ ; https://docs.aws.amazon.com/AmazonS3/latest/userguide/ ; https://docs.aws.amazon.com/serverless-application-model/ ; https://aws.amazon.com/pricing/ .
