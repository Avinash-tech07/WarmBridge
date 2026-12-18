# AI HANDOFF - WarmBridge
Updated: 18 Dec 2026 ~13:35 IST; Agent: Antigravity; Phase/task: WB-P4-T01; status: COMPLETE LOCALLY (ready for WB-P4-T02; live Cognito/DynamoDB awaiting AWS provisioning).

## Goal / acceptance
Implement production-oriented backend Cognito access-token authentication, `GetUser` profile synchronization, DynamoDB single-table data/repository foundation, server-side RBAC guards, `POST /auth/profile-sync`, and `GET /me/memberships` with offline security test coverage and zero cloud provisioning.

## Completed
- Added `aws-jwt-verify@5.2.1`, `@aws-sdk/client-cognito-identity-provider@3.1193.0`, `@aws-sdk/client-dynamodb@3.1193.0`, and `@aws-sdk/lib-dynamodb@3.1193.0` to `apps/api`.
- Implemented `apps/api/src/config/env.ts` optional auth/DB config parsing (ignores empty/`replace-with-*` placeholders so unconfigured auth/DB fail closed while `GET /health` remains active).
- Implemented single-table domain types & key helpers (`apps/api/src/domain/types.ts`, `apps/api/src/lib/dynamodbKeys.ts`), repository contracts (`apps/api/src/repositories/contracts.ts`), real DynamoDB repositories (`apps/api/src/repositories/dynamodb.repositories.ts`), and deterministic test doubles (`apps/api/src/repositories/inMemory.repositories.ts`).
- Implemented Cognito RS256 access-token verifier & `GetUser` adapter (`apps/api/src/modules/auth/cognito.ts`), `requireAuth` (`apps/api/src/middleware/auth.ts`), and server-side RBAC (`requireMembership`, `requirePlatformRole`, `resolveAuthoritativeOrgMembership` in `apps/api/src/middleware/rbac.ts`).
- Implemented `POST /auth/profile-sync` (`apps/api/src/modules/auth/auth.routes.ts`) and `GET /me/memberships` (`apps/api/src/modules/memberships/memberships.routes.ts`), wired into `apps/api/src/modules/index.ts` and `apps/api/src/app.ts`.
- Added 8 security tests in `apps/api/tests/auth.test.ts` testing real RS256 JWKS verification (synthetic RSA-2048 keys + `SimpleJwksCache`), fail-closed auth/DB, `GetUser` profile sync idempotency, unverified email rejection, self-assigned `SUPER_ADMIN` denial, `GetUser` error safety, and tenant/scope/platform RBAC.

## Offline Doubles vs. Live AWS Verification
- **Verified locally (with synthetic RSA keys & in-memory/SDK test doubles):** JWT RS256 signature/`iss`/`exp`/`token_use="access"`/`client_id` validation (`aws-jwt-verify`), `requireAuth`, `POST /auth/profile-sync`, `GET /me/memberships`, `requireMembership`, `requirePlatformRole`, fail-closed unconfigured behavior, and SAM `esbuild` packaging (`lambda.js` `1,622,971` bytes).
- **Still requires live AWS provisioning (NOT RUN here):** Real Cognito User Pool issuance + `GetUser` HTTP calls, real DynamoDB `WarmBridgeTable` reads/writes/GSI queries, Node.js 22 runtime execution, and `WB-P3-T07` cloud deployment (deferred).

## Commands / verification
- `npm run typecheck` — PASS (`@warmbridge/web` & `@warmbridge/api`)
- `npm run lint` — PASS (`@warmbridge/web` & `@warmbridge/api`)
- `npm run test` — PASS (`21/21`: `5/5` `@warmbridge/web` + `16/16` `@warmbridge/api`)
- `npm run build` — PASS (`@warmbridge/web` + `@warmbridge/api`)
- `npm audit --omit=dev` — PASS (`found 0 vulnerabilities`)
- `sam validate --lint` & `sam build` — PASS (`SAM_CLI_TELEMETRY=0`, `.aws-sam/build/WarmBridgeApiFunction/lambda.js` `1,622,971` bytes); packaged `lambda.js` local invoke returned `200 ok` on `/health` and `401 UNAUTHORIZED` on unconfigured `/me/memberships`.

## Immediate Next Task: `WB-P4-T02` — Frontend Cognito Authentication Screens & Session Integration
1. Read `design-references/INDEX.md` and inspect desktop (`1440px`) + mobile (`390px`) Stitch references under `design-references/authentication/` (Login, Register, Verify Email, Forgot/Reset Password).
2. Implement native Next.js authentication screens using the centralized `wb-*` design system (`apps/web/src/app/(auth)/...` or contract routes), Cognito Hosted/SDK auth integration configured via `NEXT_PUBLIC_COGNITO_*`, post-login `POST /auth/profile-sync` + `GET /me/memberships` client flow, and role/organisation context selection without inventing unauthorized backend APIs or exposing private credentials.
