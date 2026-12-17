# Decisions

## Human-Approved Decisions
Approved jointly by the human team (Member A & Member B) on **17 Dec 2026** (`WB-P1-T04`), subject to remaining deployment feasibility checks:

| Decision | Status | Reason / Impact |
|---|---|---|
| Retain WarmBridge Master Execution Playbook v1.2 product scope & architecture; monorepo `apps/web`, `apps/api`, `infra`, `docs` | **Approved** (17 Dec 2026) | Single coherent codebase and P0 MVP delivery scope |
| Frontend: Next.js, TypeScript, Tailwind CSS, shadcn/ui, Lucide on Vercel | **Approved, subject to eligibility & preflight** (17 Dec 2026) | Fast UI build; verify Vercel account eligibility and plan limits before deploy |
| Backend & Infra: Express modular monolith on AWS Lambda (Node.js 22), API Gateway HTTP API, Cognito, DynamoDB, private S3, CloudWatch, AWS SAM in `ap-south-1` (Mumbai) | **Approved, subject to deployment preflight** (17 Dec 2026) | Serverless cost safety under Free Plan / $100 credits; no paid plan upgrade authorized; no CloudFront/VPC/RDS/EC2 |
| DynamoDB single-table design (`WarmBridgeTable`, `GSI1`–`GSI3`, lookup/uniqueness/dedup/idempotency items) | **Approved** (17 Dec 2026) | Zero table scans; conditional `TransactWriteItems` enforce stock, claim, and delivery invariants |
| Cognito access-token authorization + server-side `GetUser` (`aws.cognito.signin.user.admin` scope) | **Approved** (17 Dec 2026) | Access tokens omit `email`/`email_verified`; `GetUser` provides verified identity attributes without trusting client claims |
| Primary MVP category `"blankets"` (category-ready model); `SUPER_ADMIN` created via restricted, auditable bootstrap only | **Approved** (17 Dec 2026) | Focused demo while preventing public privilege escalation |
| Razorpay Test Mode only (`INR`, `organisationId` attribution, separate financial ledger, `100`–`5000000` paise / `₹1`–`₹50,000` per order) | **Approved** (17 Dec 2026) | Clean test-payment bounds and strict isolation from physical stock |
| Invitation expiry `24h`; Delivery OTP `6 digits`, `10m` TTL, max `5` attempts, keyed HMAC hash, issued post-handover (`IN_TRANSIT`) to assigned volunteer only via `:taskId` | **Approved** (17 Dec 2026) | Secure, rate-limited one-time shelter delivery verification |
| Volunteer claim expiry `2h` before physical pickup (`CLAIMED` only); never automatically release stock already `IN_TRANSIT` | **Approved** (17 Dec 2026) | Prevents stale claims without risking in-flight physical stock |
| Private S3 uploads: max `5 MB`, `image/jpeg`, `image/png`, `application/pdf` with server authorization and content validation | **Approved** (17 Dec 2026) | Bounds storage and blocks spoofed uploads |
| Team ownership (Member A: backend & AWS; Member B: frontend, Stitch & UI integration) & rebaselined Phase 1–10 schedule (`EXECUTION_PLAN.md`) | **Approved** (17 Dec 2026) | Parallel tracks preserving 16h submission buffer (20 Dec 08:00–24:00 IST) |
| Brand palette (`#006BA6`, `#0496FF`, `#FFBC42`, `#D81159`, `#8F2D56`) & supporting tokens (`#F8FAFC`, `#FFFFFF`, `#0F172A`, `#475569`, `#E2E8F0`, `#15803D`, `Plus Jakarta Sans`, `Inter`, `Lucide`, card `12–16px`, button `8–10px`) | **Approved** (17 Dec 2026, `WB-P2-T09`) | Supersedes Phase 1 draft palette ("navy/blue, restrained warm orange"); matches `warmbridge_design_system.md` & Coolors baseline |
| **Superseded:** Phase 1 draft UI palette ("navy/blue, restrained warm orange" in `UI_UX_GUIDE.md`) | **Superseded** (17 Dec 2026, `WB-P2-T09`) | Replaced by approved 5-color Coolors brand palette above |

## Confirmed AWS Account Baseline (17 Dec 2026)
- AWS Free Plan active for 6 months; `$100` available credits reported by account owner.
- Required core AWS service consoles accessible; target deployment region is `ap-south-1` (Mumbai).
- **Constraint:** No paid AWS plan upgrade authorized.

## Pending Deployment Verification Items & Unverified Assumptions
- Actual IAM resource creation/deployment permissions (CloudFormation/SAM, Lambda, API Gateway, Cognito, DynamoDB, S3, CloudWatch) are **not yet verified**.
- End-to-end AWS SAM / Node.js 22 Lambda Express adapter deployment feasibility and CloudFront restriction status in `ap-south-1` are **not yet verified**.
- Vercel hosting eligibility, plan limits, and domain/CORS behavior are **not yet verified**.
- Razorpay Test Mode merchant keys/webhook setup and external hackathon student/fast-track verification remain **not yet verified**.
