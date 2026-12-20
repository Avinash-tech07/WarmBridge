# AWS Runbook (`WB-CLOUD-P2` → Phase 3 Human Deployment)

**Status (`WB-CLOUD-P3-HOTFIX-01`, 19 Dec 2026): Initial CloudFormation stack `warmbridge-dev` reached `CREATE_COMPLETE` on baseline `ef09a49`, but live `GET /health` returned HTTP `500` due to CloudWatch `AccessDeniedException: not authorized to perform ssm:GetParametersByPath on resource ...:parameter/warmbridge/production`. Hotfix committed locally (`StandardSsmParentPathRead` + `StandardSsmChildParametersRead`); manual SAM changeset update pending human execution.**

---

## 1. Account Baseline, Budget & Risks (Human-Reported)
- **AWS Profile & Region:** `--profile warmbridge`, region **`ap-south-1` (Mumbai)**.
- **Account Plan & Credits:** AWS Free Plan (`FREE` / `ACTIVE`, reported expiration `2027-06-18 UTC`), displayed **`USD 100`** promotional credits, **`USD 5`** monthly budget target.
- **Credit & Cost Reality Check:**
  - Promotional credit eligibility for a previous AWS customer still requires explicit AWS Billing verification before relying on `$100` coverage.
  - **An AWS Budget (`$5/month`) sends email alerts ONLY — it is NOT a hard spending cap.** Monitor Billing & Cost Management actively after deployment.
- **Root Session Decision:** Human developers chose temporary root console / CLI authentication for initial manual setup despite standard least-privilege IAM recommendations. Keep MFA enabled on Root, log out of root CLI sessions when idle, and never store account IDs, ARNs, tokens, or credentials in Git or agent context.

---

## 2. Prepared Cloud Architecture (`infra/template.yaml`) & Cost Protection

| Logical Resource | Type | Configuration & Cost Control |
|---|---|---|
| `WarmBridgeHttpApi` | `AWS::Serverless::HttpApi` | Payload format `2.0`, `GET /health` + default `$default` (`ApiCatchAll`) catch-all route forwarding all Express routes/methods/webhooks cleanly. Express handles CORS via `APP_ORIGIN` (`https://warmbridge-weld.vercel.app,http://localhost:3000`). Zero REST API duplication. |
| `WarmBridgeApiFunction` | `AWS::Serverless::Function` | `nodejs22.x`, `x86_64`, `256 MB`, `15s` timeout, `Handler: lambda.handler`, `esbuild` CJS bundle. `ReservedConcurrentExecutions` intentionally omitted so AWS Free/new account unreserved concurrency quotas (`>= 100` unreserved floor) do not fail deployment. |
| `WarmBridgeApiLogGroup` | `AWS::Logs::LogGroup` | `7`-day retention, structured JSON logging (`No` unlimited retention). |
| `WarmBridgeUserPool` & Client | `AWS::Cognito::UserPool` / `UserPoolClient` | Email username/verification (`COGNITO_DEFAULT`, 50 emails/day free limit), SRP password flow (`ALLOW_USER_SRP_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`), `GenerateSecret: false` for `amazon-cognito-identity-js`, `PreventUserExistenceErrors: ENABLED`, `MfaConfiguration: OFF` (no paid SMS charges or paid Advanced Security tier). |
| `WarmBridgeTable` | `AWS::DynamoDB::Table` | `PAY_PER_REQUEST` ($0 idle cost), `PK`/`SK` + `GSI1`–`GSI3` (`ALL` projections), `expiresAtEpochSec` TTL enabled, `DeletionProtectionEnabled: true`, `DeletionPolicy: Retain`, `PointInTimeRecoveryEnabled: false` (avoids PITR charges). |
| `WarmBridgeEvidenceBucket` + Policy | `AWS::S3::Bucket` / `BucketPolicy` | Private bucket (`BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets` all `true`), `SSEAlgorithm: AES256`, HTTPS-only bucket policy, presigned PUT/GET CORS locked to `AllowedOrigins`, incomplete multipart upload abort after `1` day. |

**Explicitly excluded paid/unnecessary services:** Zero EC2, RDS/PostgreSQL, NAT Gateway, ALB/NLB, CloudFront, VPC endpoints, Cognito SMS MFA, Advanced Security, Provisioned DynamoDB, Secrets Manager (`$0.40/secret/mo` avoided), or custom Route53 domains.

### SSM Parameter Store & KMS Cost Notes
- Secrets (`invite-hmac-secret`, `otp-hmac-secret`, `razorpay-key-id`, `razorpay-key-secret`, `razorpay-webhook-secret`) are stored as **Standard SSM Parameters (`SecureString`)** under `/warmbridge/production/*` and read once per Lambda cold start via `@aws-sdk/client-ssm` (`GetParametersByPathCommand`, `WithDecryption: true`).
- **Charges:** Standard SSM parameters cost **$0.00/month** (up to 10,000 params, 40 RPS). Encryption uses the default AWS-managed key (`alias/aws/ssm`, $0 CMK fee; KMS decrypt requests fall within AWS KMS 20,000 free requests/month and occur once per Lambda cold start, not per HTTP request).

---

## 3. Exact Phase 3 Human Deployment Procedure (PowerShell)

Run these commands manually in PowerShell from `D:\WarmBridge` only when ready to provision live AWS resources:

### Step 1 — Verify AWS Identity & Region
```powershell
aws sts get-caller-identity --profile warmbridge --region ap-south-1
aws configure get region --profile warmbridge
```

### Step 2 — Check Remaining Credits & Confirm `$5` Budget Alert
- In AWS Console → **Billing and Cost Management**:
  1. Confirm Free Plan status and promotional credit applicability.
  2. Verify your **`$5.00` monthly zero/low-spend AWS Budget** alert email notification is active.

### Step 3 — Run Local SAM Validate & Build
```powershell
$env:SAM_CLI_TELEMETRY = "0"
$env:PATH = "$PWD\node_modules\.bin;$env:PATH"
sam validate --lint --template-file infra/template.yaml --region ap-south-1
sam build --template-file infra/template.yaml --build-dir .aws-sam/build
```

### Step 4 — Create CloudFormation Changeset WITHOUT Executing
```powershell
sam deploy `
  --template-file .aws-sam/build/template.yaml `
  --stack-name warmbridge-dev `
  --region ap-south-1 `
  --profile warmbridge `
  --resolve-s3 `
  --capabilities CAPABILITY_IAM `
  --no-execute-changeset `
  --parameter-overrides EnvironmentName=production AppPrefix=warmbridge AllowedOrigins="https://warmbridge-weld.vercel.app,http://localhost:3000"
```

### Step 5 — Inspect Changeset Resources, IAM Policies & Estimated Cost
Copy `<CHANGE_SET_NAME_OR_ARN>` printed by Step 4 and run:
```powershell
aws cloudformation describe-change-set `
  --stack-name warmbridge-dev `
  --change-set-name "<CHANGE_SET_NAME_OR_ARN>" `
  --region ap-south-1 `
  --profile warmbridge
```
Verify **only** the expected resources appear (`WarmBridgeApiLogGroup`, `WarmBridgeUserPool`, `WarmBridgeUserPoolClient`, `WarmBridgeTable`, `WarmBridgeEvidenceBucket`, `WarmBridgeEvidenceBucketPolicy`, `WarmBridgeHttpApi`, `WarmBridgeApiFunction`, Lambda execution role, HTTP API routes/permissions) and zero unexpected IAM wildcards or paid resources (`RDS`, `NATGateway`, `SecretsManager`, `CloudFront`, `EC2`).

### Step 6 — Human Approval Gate & Step 7 — Execute Deployment
Only after both developers approve the reviewed changeset:
```powershell
aws cloudformation execute-change-set `
  --stack-name warmbridge-dev `
  --change-set-name "<CHANGE_SET_NAME_OR_ARN>" `
  --region ap-south-1 `
  --profile warmbridge

aws cloudformation wait stack-create-complete `
  --stack-name warmbridge-dev `
  --region ap-south-1 `
  --profile warmbridge
```

### Step 8 — Retrieve & Record Stack Outputs (Keep Private to Environment Config)
```powershell
$outputs = aws cloudformation describe-stacks `
  --stack-name warmbridge-dev `
  --region ap-south-1 `
  --profile warmbridge `
  --query "Stacks[0].Outputs" | ConvertFrom-Json
$outputs | Format-Table OutputKey, OutputValue -AutoSize
```
Capture: `ApiBaseUrl`, `HealthEndpointUrl`, `CognitoUserPoolId`, `CognitoClientId`, `DynamoDbTableName`, `UploadBucketName`, `SsmParamPrefix`.

### Step 9 — Test Live `GET /health` & Protected Route Auth
```powershell
$healthUrl = ($outputs | Where-Object OutputKey -eq "HealthEndpointUrl").OutputValue
$apiBase = ($outputs | Where-Object OutputKey -eq "ApiBaseUrl").OutputValue
Invoke-RestMethod -Uri $healthUrl -Method Get
# Confirm protected route fails closed with 401 UNAUTHORIZED (not 500 or 200):
try { Invoke-WebRequest -Uri "$apiBase/me/memberships" -Method Get } catch { $_.Exception.Response.StatusCode.value__ }
```

### Step 10 — Verify DynamoDB, Cognito & Private S3
```powershell
$table = ($outputs | Where-Object OutputKey -eq "DynamoDbTableName").OutputValue
$poolId = ($outputs | Where-Object OutputKey -eq "CognitoUserPoolId").OutputValue
$bucket = ($outputs | Where-Object OutputKey -eq "UploadBucketName").OutputValue

aws dynamodb describe-table --table-name $table --region ap-south-1 --profile warmbridge --query "Table.{Status:TableStatus,Billing:BillingModeSummary.BillingMode,DeletionProtection:DeletionProtectionEnabled,GSIs:GlobalSecondaryIndexes[*].IndexName}"
aws dynamodb describe-time-to-live --table-name $table --region ap-south-1 --profile warmbridge
aws cognito-idp describe-user-pool --user-pool-id $poolId --region ap-south-1 --profile warmbridge --query "UserPool.{Name:Name,Status:Status,MFA:MfaConfiguration}"
aws s3api get-public-access-block --bucket $bucket --region ap-south-1 --profile warmbridge
```

### Step 11 — Configure Standard SSM Secrets & Bootstrap `SUPER_ADMIN`
Generate distinct cryptographically random 32+ byte secrets (never echo secrets to shared terminals/Git):
```powershell
$prefix = ($outputs | Where-Object OutputKey -eq "SsmParamPrefix").OutputValue
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
function New-HexSecret { $b = New-Object byte[] 32; $rng.GetBytes($b); ($b | ForEach-Object { $_.ToString("x2") }) -join "" }

aws ssm put-parameter --name "$prefix/invite-hmac-secret" --type SecureString --value (New-HexSecret) --overwrite --region ap-south-1 --profile warmbridge
aws ssm put-parameter --name "$prefix/otp-hmac-secret" --type SecureString --value (New-HexSecret) --overwrite --region ap-south-1 --profile warmbridge

# Enter Razorpay Test Mode values securely when prompted (MUST start with rzp_test_!):
$rzpId = Read-Host "Razorpay Test Key ID (rzp_test_...)"
$rzpSecret = Read-Host "Razorpay Test Key Secret" -AsSecureString
$rzpWhSecret = Read-Host "Razorpay Test Webhook Secret" -AsSecureString
$bstr1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($rzpSecret)
$bstr2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($rzpWhSecret)
aws ssm put-parameter --name "$prefix/razorpay-key-id" --type SecureString --value $rzpId --overwrite --region ap-south-1 --profile warmbridge
aws ssm put-parameter --name "$prefix/razorpay-key-secret" --type SecureString --value ([Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr1)) --overwrite --region ap-south-1 --profile warmbridge
aws ssm put-parameter --name "$prefix/razorpay-webhook-secret" --type SecureString --value ([Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr2)) --overwrite --region ap-south-1 --profile warmbridge
```
Next, register & email-verify your human admin user via Cognito (`/register` + `/verify-email` once Step 12 is wired, or `aws cognito-idp sign-up` + email code), then run the **one-time `SUPER_ADMIN` bootstrap** (prevents duplicates & requires verified Cognito email):
```powershell
$env:AWS_PROFILE = "warmbridge"
npx tsx apps/api/src/scripts/bootstrapSuperAdmin.ts `
  --user-pool-id $poolId `
  --table-name $table `
  --email "<VERIFIED_SUPER_ADMIN_EMAIL>" `
  --region ap-south-1
```

### Step 12 — Connect Vercel Production Environment & Razorpay Webhook
In **Vercel Dashboard → Project Settings → Environment Variables (Production)** set:
- `NEXT_PUBLIC_API_BASE_URL` = `<ApiBaseUrl>` (no trailing slash)
- `NEXT_PUBLIC_AWS_REGION` = `ap-south-1`
- `NEXT_PUBLIC_COGNITO_USER_POOL_ID` = `<CognitoUserPoolId>`
- `NEXT_PUBLIC_COGNITO_CLIENT_ID` = `<CognitoClientId>`
- `NEXT_PUBLIC_RAZORPAY_KEY_ID` = `<rzp_test_...>`
- `NEXT_PUBLIC_WEBSOCKET_URL` = `<WebSocketUrl>` (full wss URL including /live for Improvement 03)

OpenFreeMap Liberty requires no map API key.

Trigger a **Vercel Production Redeploy** so Next.js bakes these `NEXT_PUBLIC_*` values. In **Razorpay Dashboard (Test Mode) → Webhooks**, register `<ApiBaseUrl>/payments/webhook` for `payment.captured` & `payment.failed` with matching `razorpay-webhook-secret`.

### Step 13 — Live Multi-Role End-to-End Test
Execute the walkthrough in [DEMO_SCRIPT.md](DEMO_SCRIPT.md) (`NGO Apply -> Super Admin Approve -> Invite Centre/Shelter Managers -> Approve Volunteer -> Pledge 10 -> Inspect 9 -> Request 5 -> Allocate 5 -> Claim -> Handover -> 6-Digit OTP -> Delivered -> Razorpay ₹500 Test Mode`).

### Step 14 — Inspect CloudWatch Logs & Billing
```powershell
$logGroup = aws cloudformation describe-stack-resource --stack-name warmbridge-dev --logical-resource-id WarmBridgeApiLogGroup --region ap-south-1 --profile warmbridge --query "StackResourceDetail.PhysicalResourceId" --output text
aws logs tail $logGroup --since 30m --region ap-south-1 --profile warmbridge
```
Confirm zero leaked OTPs/tokens/secrets in CloudWatch Logs and review AWS Billing dashboard charges.

---

## Rollback & Cleanup Notes
- `WarmBridgeTable` (`DeletionProtectionEnabled: true`, `DeletionPolicy: Retain`) and `WarmBridgeEvidenceBucket` (`DeletionPolicy: Retain`) protect live data against accidental stack deletion.
- To intentionally tear down after submission, disable table deletion protection, empty S3 buckets (evidence bucket + SAM `--resolve-s3` bucket), and run `sam delete --stack-name warmbridge-dev --region ap-south-1 --profile warmbridge`.
