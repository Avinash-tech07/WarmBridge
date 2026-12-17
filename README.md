# WarmBridge

Winter-relief coordination and delivery platform. One auditable journey: pledge → receipt/inspection → stock → request → allocation → pickup → shelter verification.

**Status:** Phase 3 application skeleton complete locally (`WB-P3-T02`, 17 Dec 2026); Phase 1 & Phase 2 committed (`65258dc` on `main`). No AWS resources provisioned or deployed yet; Node.js 22 Lambda runtime verification is **NOT RUN** locally (local runtime is Node.js `v24.22.1`). Baseline: Master Execution Playbook v1.2, 17 December 2026 (external reference not stored in repo).

## Monorepo Setup
- `apps/web`: Next.js `16.5.3` (App Router, TypeScript, Tailwind CSS `4.3.3`, shadcn/ui `4.24.1`, `lucide-react` `0.511.0`) on port `3000`.
- `apps/api`: Express `4.22.3` (TypeScript, Node.js `>=22` compatible ESM/NodeNext configuration, Vitest `3.2.7`, Supertest `7.3.2`) on port `4000`.
- `infra`: Reserved for AWS SAM infrastructure (`template.yaml`, `samconfig.toml`) in `ap-south-1`.
- `design-references`: 52 desktop/mobile HTML screen pairs (`104` HTMLs), design system Markdown, and [INDEX.md](design-references/INDEX.md).

## Actual Workspace Commands
```bash
npm install
npm run dev:api      # Express API on http://localhost:4000 (GET /health)
npm run dev:web      # Next.js frontend on http://localhost:3000
npm run typecheck    # TypeScript checks across apps/web and apps/api
npm run lint         # ESLint across apps/web and apps/api
npm run test:api     # Vitest + Supertest API tests
npm run build        # Production builds for apps/web and apps/api
```

Environment variables (copy placeholders from `.env.example`, `apps/web/.env.example`, and `apps/api/.env.example` into local ignored `.env` / `.env.local` files; never commit secrets or put server secrets in the browser):
`NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, `PORT`, `NODE_ENV`, `APP_ORIGIN`, `AWS_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `DYNAMODB_TABLE_NAME`, `UPLOAD_BUCKET_NAME`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `OTP_HMAC_SECRET`, `INVITE_HMAC_SECRET`. Configure Cognito app client with `aws.cognito.signin.user.admin` scope for server-side `GetUser` lookups.

## Control documents
- Product: [PRD](docs/PRD.md), [scope](docs/MVP_SCOPE.md), [flows](docs/USER_FLOWS.md)
- Technical: [architecture](docs/ARCHITECTURE.md), [data](docs/DATA_MODEL.md), [API](docs/API_CONTRACT.md), [security](docs/SECURITY_AND_RBAC.md)
- Execution: [plan](docs/EXECUTION_PLAN.md), [progress](docs/PROGRESS.md), [handoff](docs/AI_HANDOFF.md), [decisions](docs/DECISIONS.md), [agent rules](AGENTS.md)
- Delivery: [UI](docs/UI_UX_GUIDE.md), [AWS](docs/AWS_RUNBOOK.md), [tests](docs/TEST_PLAN.md), [deployment](docs/DEPLOYMENT.md), [demo](docs/DEMO_SCRIPT.md)
