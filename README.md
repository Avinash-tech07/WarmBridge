# WarmBridge

Winter-relief coordination and delivery platform. One auditable journey: pledge → receipt/inspection → stock → request → allocation → pickup → shelter verification.

**Status:** Phase 1 control pack approved (17 Dec 2026, WB-P1-T04), subject to remaining AWS/Vercel deployment feasibility checks; no application implementation, AWS provisioning, or deployment performed yet. Baseline: Master Execution Playbook v1.2, 17 December 2026 (external reference not stored in repo).

## Approved baseline setup
Single monorepo; Next.js (TypeScript, Tailwind CSS, shadcn/ui, Lucide) frontend on Vercel (subject to eligibility/preflight), TypeScript Express modular monolith on AWS Lambda (Node.js 22), API Gateway HTTP API, Cognito User Pools, DynamoDB single-table, private S3, CloudWatch, and AWS SAM in `ap-south-1` (Mumbai). Directories `apps/web`, `apps/api`, `infra` are approved in layout and will be scaffolded in Phase 3 after preflight. Verify IAM creation permissions, Node.js 22 adapter, and Vercel limits before scaffolding/provisioning. Install/run/build/deploy commands will be added after package scripts and SAM configuration actually exist. Do not run invented scripts.

Candidate environment variable names (no values): `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, `AWS_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `DYNAMODB_TABLE_NAME`, `UPLOAD_BUCKET_NAME`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `OTP_HMAC_SECRET`, `INVITE_HMAC_SECRET`, `APP_ORIGIN`. Configure Cognito app client with `aws.cognito.signin.user.admin` scope for server-side `GetUser` lookups. Use local ignored env files and managed deployment secrets; never put credentials in the browser.

## Control documents
- Product: [PRD](docs/PRD.md), [scope](docs/MVP_SCOPE.md), [flows](docs/USER_FLOWS.md)
- Technical: [architecture](docs/ARCHITECTURE.md), [data](docs/DATA_MODEL.md), [API](docs/API_CONTRACT.md), [security](docs/SECURITY_AND_RBAC.md)
- Execution: [plan](docs/EXECUTION_PLAN.md), [progress](docs/PROGRESS.md), [handoff](docs/AI_HANDOFF.md), [decisions](docs/DECISIONS.md), [agent rules](AGENTS.md)
- Delivery: [UI](docs/UI_UX_GUIDE.md), [AWS](docs/AWS_RUNBOOK.md), [tests](docs/TEST_PLAN.md), [deployment](docs/DEPLOYMENT.md), [demo](docs/DEMO_SCRIPT.md)
