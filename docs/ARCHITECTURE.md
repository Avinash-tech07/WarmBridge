# Architecture
**Approved baseline (17 Dec 2026, WB-P1-T04), subject to remaining AWS/Vercel deployment feasibility checks.**

## Topology & Stack
- **Frontend:** Next.js, TypeScript, Tailwind CSS, shadcn/ui, Lucide; hosted on Vercel (subject to hosting eligibility and account preflight).
- **API:** Express modular monolith running on AWS Lambda (Node.js 22 via a maintained Express-Lambda adapter) behind HTTPS API Gateway HTTP API.
- **Data, Storage & Observability:** DynamoDB single-table (`WarmBridgeTable`), private Amazon S3 bucket (`UPLOAD_BUCKET_NAME`), Amazon CloudWatch Logs (short retention, redacted structured logs).
- **Auth:** Amazon Cognito User Pools. Client signs in and passes Bearer Cognito access token (`token_use = "access"`). API verifies JWT signature/claims locally and calls Cognito `GetUser` (requiring `aws.cognito.signin.user.admin` scope on the User Pool App Client) when verified `email` or profile attributes are needed (e.g., `/auth/profile-sync` and `/memberships/invitations/accept`). App memberships in DynamoDB remain authoritative for RBAC.
- **Payments:** Razorpay Test Mode server-to-server (`INR`, `organisationId`-attributed, separate financial ledger).
- **Infrastructure as Code:** AWS SAM + CLI in single region `ap-south-1` (Mumbai), subject to account preflight.

## Modular Monolith Structure
- Proposed monorepo layout: `apps/web`, `apps/api`, `infra`, `docs`.
- Backend modules: `auth`, `users`, `organisations`, `memberships`, `invitations`, `centres`, `shelters`, `donations`, `payments`, `inventory`, `requests`, `allocations`, `pickups`, `deliveries`, `audit`, `uploads`, `analytics`.
- Shared authorization/validation, error mapping, idempotency, and DynamoDB data-access layer in one backend deployment.

## Exclusions & Verification Gates
- Excluded: CloudFront (prior account restriction), NAT Gateway, EC2, RDS, Redis, VPC complexity, Kubernetes, microservices, or other unapproved paid services.
- Verify Node.js 22 Lambda/Express adapter, SAM CLI, AWS account permissions/credits in `ap-south-1`, and Vercel limits before scaffolding or provisioning.

## Improvement 03/11

The HTTP Lambda serves authenticated tickets, nearby searches, notification state and tracking snapshots and writes. API Gateway WebSockets use SocketFunction for lifecycle and validated subscriptions, with no persistent application server. EventsFunction consumes filtered DynamoDB Streams, creates deterministic recipient records and posts invalidations through the Management API. The existing table retains its indexes and TTL. The client shell owns one socket per tab. MapLibre GL JS renders OpenFreeMap Liberty vector tiles and Places V2 resolves facility addresses. See [operating guide](REALTIME.md) for dependencies, recovery, usage limits and deployment.
