# Progress
Updated: 18 Dec 2026 ~15:10 IST.
Current: **Phase 5 / `WB-P5-T01` COMPLETE LOCALLY** — Physical Blanket Donations, Walk-ins, Collection Centre Inspection & Atomic Inventory Ledger complete (`42/42` automated tests, SAM validate/build + packaged Lambda smoke, Chrome `1440px`/`390px` verified), ready for **Phase 6** (Shelter Requests, Stock Availability & NGO Allocation). **`WB-P3-T07` (live AWS deployment) remains DEFERRED.**
Completed:
- Committed milestones on `main`: Phase 1 (`858ee44`), Phase 2 (`65258dc`), `WB-P3-T01`–`T03` & `T05` (`2d2447d`), `WB-P3-T06` (`7a1e09c`), `WB-P3-T06A` (`2589709`), `WB-P3-T04` (`ac62841`), Phase 3 completion (`d6f3697`), `WB-P4-T01` (`c07d7b4`), `WB-P4-T02` (`213c137`), `WB-P4-T03` (`a1a29cc`).
- `WB-P5-T01` (Backend Donations & Inventory Ledger):
  - Extended [domain/types.ts](../apps/api/src/domain/types.ts) and [dynamodbKeys.ts](../apps/api/src/lib/dynamodbKeys.ts) with `Donation`, `InventoryBalance`, and `InventoryMovement` entities, GSIs (`GSI1` by donor, `GSI2` by centre/category), and base keys.
  - Added shared accounting invariant & validation logic in [inventoryLedger.ts](../apps/api/src/modules/donations/inventoryLedger.ts) (`acceptedTotal === available + reserved + inTransit + delivered + writtenOff`) and conditional `TransactWriteCommand` / optimistic `version` operations in [contracts.ts](../apps/api/src/repositories/contracts.ts), [dynamodb.repositories.ts](../apps/api/src/repositories/dynamodb.repositories.ts) (fail-closed when unconfigured), and [inMemory.repositories.ts](../apps/api/src/repositories/inMemory.repositories.ts) (test doubles only).
  - Implemented and mounted [donations.routes.ts](../apps/api/src/modules/donations/donations.routes.ts) and [inventory.routes.ts](../apps/api/src/modules/inventory/inventory.routes.ts) in [modules/index.ts](../apps/api/src/modules/index.ts):
    - `POST /donations/pledges` (`"blankets"` only, approved NGO + active centre validation, `Idempotency-Key`, zero stock mutation)
    - `GET /donations` (`?mine=true` donor list, or org/centre-scoped `NGO_ADMIN` / assigned `CENTRE_MANAGER`), `GET /donations/:donationId`, `POST /donations/:donationId/cancel` (`PLEDGED -> CLOSED` before receipt)
    - `POST /centres/:centreId/donations/walk-in` (assigned `CENTRE_MANAGER`, non-PII `donorNote?` only, atomic accepted stock increment)
    - `POST /donations/:donationId/inspect-and-receive` (assigned `CENTRE_MANAGER`, `PLEDGED -> ACCEPTED | PARTIALLY_ACCEPTED | REJECTED`, atomic stock & movement write, duplicate/concurrent conflict protection)
    - `GET /inventory` and `GET /inventory/movements` (`NGO_ADMIN` or assigned `CENTRE_MANAGER`, invariant checks)
- `WB-P5-T01` (Frontend Donor & Collection Centre Workflows + Navigation):
  - Created typed API client [donations-api.ts](../apps/web/src/lib/donations-api.ts), shared sidebars & status pills [role-sidebars.tsx](../apps/web/src/components/donations/role-sidebars.tsx), and centre membership scope resolver [use-centre-scope.ts](../apps/web/src/components/donations/use-centre-scope.ts).
  - Built Donor Stitch pages: [donor/page.tsx](../apps/web/src/app/donor/page.tsx) (`/donor`), [donor/pledge/page.tsx](../apps/web/src/app/donor/pledge/page.tsx) (`/donor/pledge`), [donor/donations/page.tsx](../apps/web/src/app/donor/donations/page.tsx) (`/donor/donations`), [donor/donations/[donationId]/page.tsx](../apps/web/src/app/donor/donations/%5BdonationId%5D/page.tsx) (`/donor/donations/[donationId]`), [donor/confirmation/page.tsx](../apps/web/src/app/donor/confirmation/page.tsx) (`/donor/confirmation`).
  - Built Collection Centre Stitch pages: [centre/page.tsx](../apps/web/src/app/centre/page.tsx) (`/centre`), [centre/incoming/page.tsx](../apps/web/src/app/centre/incoming/page.tsx) (`/centre/incoming`), [centre/walk-in/page.tsx](../apps/web/src/app/centre/walk-in/page.tsx) (`/centre/walk-in`), [centre/inspect/page.tsx](../apps/web/src/app/centre/inspect/page.tsx) (`/centre/inspect`), [centre/inspect/[donationId]/page.tsx](../apps/web/src/app/centre/inspect/%5BdonationId%5D/page.tsx) (`/centre/inspect/[donationId]`), [centre/inventory/page.tsx](../apps/web/src/app/centre/inventory/page.tsx) (`/centre/inventory`).
  - Connected landing **Donate Blankets** CTAs & updated stale copy in [page.tsx](../apps/web/src/app/page.tsx), [landing-data.ts](../apps/web/src/components/landing/landing-data.ts), [public-footer.tsx](../apps/web/src/components/layout/public-footer.tsx), [workspaces/page.tsx](../apps/web/src/app/workspaces/page.tsx), and [welcome/page.tsx](../apps/web/src/app/welcome/page.tsx).
  - Added automated tests in [apps/api/tests/donations.test.ts](../apps/api/tests/donations.test.ts) (`4` comprehensive suites) and [apps/web/tests/donations.test.ts](../apps/web/tests/donations.test.ts) (`3` tests).
Verification results (18 Dec 2026, Windows 11, Node.js `v24.22.1`, npm `11.19.1`, AWS SAM CLI `1.175.0`, headless Google Chrome):
- `npm run typecheck`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run lint`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run test`: **PASS** (`42/42` total: `@warmbridge/web` `18/18` `tsx --test`; `@warmbridge/api` `24/24` across 5 Vitest files `health.test.ts` (5), `lambda.test.ts` (3), `auth.test.ts` (8), `onboarding.test.ts` (4), `donations.test.ts` (4)).
- `npm run build`: **PASS** (`@warmbridge/web` Next.js 16.5.3 Turbopack build for all 26 app routes + `@warmbridge/api` `tsc -p tsconfig.build.json`).
- `npm audit --omit=dev`: **PASS** (`found 0 vulnerabilities`).
- `sam validate --lint --template-file infra/template.yaml --region ap-south-1` & `sam build --template-file infra/template.yaml --build-dir .aws-sam/build` + `.aws-sam/build/WarmBridgeApiFunction/lambda.js` smoke: **PASS** (`GET /health` -> `200`, `POST /donations/pledges` unauth -> `401`, `GET /inventory` unauth -> `401`).
- Headless Chrome verification (`1440x900` & `390x844`): **PASS** (HTTP `200` on `/` + all 11 `/donor*` and `/centre*` routes, `/donor/pledge` CTA verified on `/`, `noHorizontalOverflow: true`, unauthenticated redirect to `/login`).
- **Not Run / Still Unverified Live:**
  - Live AWS Cognito, DynamoDB (`WarmBridgeTable`), and S3 cloud execution (`WB-P3-T07` deferred).
  - Live Vercel preview/production deployment verification of Phase 5 commits (`git push origin main` != verified Vercel deploy).
  - Manual human visual inspection and Node.js 22 exact Lambda runtime execution (`v24.22.1` locally).
Next action: **Phase 6 — Shelter Requests, Stock Availability & NGO Allocation.**
