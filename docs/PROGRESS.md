# Progress
Updated: 18 Dec 2026 ~15:40 IST.
Current: **Phase 6 / `WB-P6-T01` COMPLETE LOCALLY** — Shelter Requests, Stock Availability Suggestions, Atomic Allocation + `PickupTask` Creation & Safe Pre-Handover Cancellation complete (`47/47` automated tests, SAM validate/build + packaged Lambda smoke, Chrome `1440px`/`390px` verified), ready for **Phase 7** (Volunteer Pickup, Centre Handover & OTP-Verified Shelter Delivery). **`WB-P3-T07` (live AWS deployment) remains DEFERRED.**
Completed:
- Committed milestones on `main`: Phase 1 (`858ee44`), Phase 2 (`65258dc`), `WB-P3-T01`–`T03` & `T05` (`2d2447d`), `WB-P3-T06` (`7a1e09c`), `WB-P3-T06A` (`2589709`), `WB-P3-T04` (`ac62841`), Phase 3 completion (`d6f3697`), `WB-P4-T01` (`c07d7b4`), `WB-P4-T02` (`213c137`), `WB-P4-T03` (`a1a29cc`), `WB-P5-T01` (`0dbdb8f`).
- `WB-P6-T01` (Backend Shelter Requests, Suggestions & Atomic Allocations):
  - Extended [domain/types.ts](../apps/api/src/domain/types.ts) and [dynamodbKeys.ts](../apps/api/src/lib/dynamodbKeys.ts) with `ShelterRequest`, `Allocation`, and `PickupTask` entities plus `GSI2`/`GSI3` and base `ORG#<orgId>` keys.
  - Extended [inventoryLedger.ts](../apps/api/src/modules/donations/inventoryLedger.ts) with `applyReserveInventoryDelta` (`available -> reserved`) and `applyReleaseReservedInventoryDelta` (`reserved -> available`), keeping `acceptedTotal === available + reserved + inTransit + delivered + writtenOff` invariant enforced on every transition.
  - Extended [contracts.ts](../apps/api/src/repositories/contracts.ts), [dynamodb.repositories.ts](../apps/api/src/repositories/dynamodb.repositories.ts) (atomic multi-item `TransactWriteCommand` + fail-closed `createUnconfiguredRepositories`), and [inMemory.repositories.ts](../apps/api/src/repositories/inMemory.repositories.ts) (strictly test doubles).
  - Implemented and mounted [shelterRequests.routes.ts](../apps/api/src/modules/requests/shelterRequests.routes.ts) and [allocations.routes.ts](../apps/api/src/modules/allocations/allocations.routes.ts) in [modules/index.ts](../apps/api/src/modules/index.ts):
    - `POST /shelter-requests` (active `SHELTER_MANAGER` for assigned shelter, `"blankets"` only), `GET /shelter-requests`, `GET /shelter-requests/:requestId` (role/tenant/shelter scoped), `POST /shelter-requests/:requestId/review` (`APPROVE` | `PARTIALLY_APPROVE` | `REJECT`), `POST /shelter-requests/:requestId/cancel` (unallocated remaining quantity only).
    - `POST /allocations/suggestions` (read-only deterministic availability plan across approved org centres without reserving stock or creating tasks).
    - `POST /allocations` (authorized `NGO_ADMIN`, 7-item conditional transaction reserving `available -> reserved`, creating `Allocation` `RESERVED`, `PickupTask` `AVAILABLE`, and `InventoryMovement` `RESERVE`, concurrent conflict `409`, `Idempotency-Key` replay support).
    - `GET /allocations`, read-only `GET /pickups` (displays `PickupTask` status in UI; Phase 7 claim/handover/OTP routes intentionally omitted), and `POST /allocations/:allocationId/cancel` (pre-handover restore `reserved -> available` once; `PICKUP_IN_PROGRESS`/`IN_TRANSIT` denied with `409 CONFLICT`).
- `WB-P6-T01` (Frontend Shelter Manager & NGO Admin Workflows):
  - Created typed API client [allocations-api.ts](../apps/web/src/lib/allocations-api.ts), shared sidebars & status pills [role-sidebars.tsx](../apps/web/src/components/allocations/role-sidebars.tsx), and membership scope hooks [use-org-scope.ts](../apps/web/src/components/allocations/use-org-scope.ts).
  - Built Shelter Manager Stitch pages: [shelter/page.tsx](../apps/web/src/app/shelter/page.tsx) (`/shelter`), [shelter/request/page.tsx](../apps/web/src/app/shelter/request/page.tsx) (`/shelter/request`), [shelter/requests/page.tsx](../apps/web/src/app/shelter/requests/page.tsx) (`/shelter/requests`), [shelter/requests/[requestId]/page.tsx](../apps/web/src/app/shelter/requests/%5BrequestId%5D/page.tsx) (`/shelter/requests/[requestId]`).
  - Built NGO Admin Stitch pages: [ngo/overview/page.tsx](../apps/web/src/app/ngo/overview/page.tsx) (`/ngo/overview`), [ngo/inventory/page.tsx](../apps/web/src/app/ngo/inventory/page.tsx) (`/ngo/inventory`), [ngo/requests/page.tsx](../apps/web/src/app/ngo/requests/page.tsx) (`/ngo/requests`), [ngo/allocations/page.tsx](../apps/web/src/app/ngo/allocations/page.tsx) (`/ngo/allocations`).
  - Updated [workspaces/page.tsx](../apps/web/src/app/workspaces/page.tsx) role routing and [ngo/volunteers/page.tsx](../apps/web/src/app/ngo/volunteers/page.tsx) shared sidebar.
  - Added automated tests in [apps/api/tests/allocations.test.ts](../apps/api/tests/allocations.test.ts) (`3` multi-step suites) and [apps/web/tests/allocations.test.ts](../apps/web/tests/allocations.test.ts) (`2` unit tests).
Verification results (18 Dec 2026, Windows 11, Node.js `v24.22.1`, npm `11.19.1`, AWS SAM CLI `1.175.0`, headless Google Chrome):
- `npm run typecheck`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run lint`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run test`: **PASS** (`47/47` total: `@warmbridge/web` `20/20` `tsx --test`; `@warmbridge/api` `27/27` across 6 Vitest files `health.test.ts` (5), `lambda.test.ts` (3), `auth.test.ts` (8), `onboarding.test.ts` (4), `donations.test.ts` (4), `allocations.test.ts` (3)).
- `npm run build`: **PASS** (`@warmbridge/web` Next.js 16.5.3 Turbopack build — 37 build entries / 34 routes compiled + `@warmbridge/api` `tsc -p tsconfig.build.json`).
- `npm audit --omit=dev`: **PASS** (`found 0 vulnerabilities`).
- `sam validate --lint --template-file infra/template.yaml --region ap-south-1` & `sam build --template-file infra/template.yaml --build-dir .aws-sam/build` + `.aws-sam/build/WarmBridgeApiFunction/lambda.js` smoke: **PASS** (`GET /health` -> `200`, `POST /shelter-requests` unauth -> `401`, `POST /allocations` unauth -> `401`).
- Headless Chrome verification (`1440x900` & `390x844`): **PASS** (HTTP `200` on all 8 `/shelter*` and `/ngo/*` routes, `noHorizontalOverflow: true` across desktop `1440px` and mobile `390px`, unauthenticated redirect to `/login`).
- **Not Run / Still Unverified Live:**
  - Live AWS Cognito, DynamoDB (`WarmBridgeTable`), and S3 cloud execution (`WB-P3-T07` deferred).
  - Live Vercel preview/production deployment verification of Phase 6 commits (`git push origin main` != verified Vercel deploy).
  - Manual human visual inspection and Node.js 22 exact Lambda runtime execution (`v24.22.1` locally).
Next action: **Phase 7 — Volunteer Pickup, Centre Handover & OTP-Verified Shelter Delivery.**
