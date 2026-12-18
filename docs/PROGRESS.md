# Progress
Updated: 18 Dec 2026 ~13:35 IST.
Current: **Phase 4 / `WB-P4-T01` COMPLETE LOCALLY** — Backend Cognito Authentication & Scoped RBAC Foundation implemented, verified with `21/21` automated tests + SAM `esbuild` bundle smoke, and ready for `WB-P4-T02`. **`WB-P3-T07` (live AWS deployment) remains DEFERRED.**
Completed:
- Committed milestones on `main`: Phase 1 (`858ee44`), Phase 2 (`65258dc`), `WB-P3-T01`–`T03` & `T05` (`2d2447d`), `WB-P3-T06` (`7a1e09c`), `WB-P3-T06A` (`2589709`), `WB-P3-T04` (`ac62841`), Phase 3 completion (`d6f3697`).
- `WB-P4-T01` (Backend Authentication & Scoped RBAC Foundation):
  - Updated [env.ts](../apps/api/src/config/env.ts) to parse optional `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, and `DYNAMODB_TABLE_NAME` safely (treating `replace-with-*` placeholders as unconfigured so auth/DB fail closed while `GET /health` remains active).
  - Created domain & single-table key modules [types.ts](../apps/api/src/domain/types.ts), [dynamodbKeys.ts](../apps/api/src/lib/dynamodbKeys.ts), and [contracts.ts](../apps/api/src/repositories/contracts.ts).
  - Implemented AWS DynamoDB DocumentClient repositories (`DynamoUserRepository`, `DynamoMembershipRepository`, `DynamoOrganisationRepository`, fail-closed `createUnconfiguredRepositories`) in [dynamodb.repositories.ts](../apps/api/src/repositories/dynamodb.repositories.ts) fetching authoritative base `PK`/`SK` items for authorization, plus deterministic test doubles in [inMemory.repositories.ts](../apps/api/src/repositories/inMemory.repositories.ts).
  - Implemented `AwsCognitoAccessTokenVerifier` (`aws-jwt-verify` RS256 JWKS, `iss`, `exp`, `token_use="access"`, `client_id`), `AwsCognitoProfileFetcher` (`GetUserCommand`), and fail-closed defaults in [cognito.ts](../apps/api/src/modules/auth/cognito.ts).
  - Implemented `requireAuth` in [auth.ts](../apps/api/src/middleware/auth.ts) and server-side RBAC (`requireMembership`, `requirePlatformRole`, `resolveAuthoritativeOrgMembership`, `X-Organisation-Id` validation) in [rbac.ts](../apps/api/src/middleware/rbac.ts).
  - Implemented `POST /auth/profile-sync` ([auth.routes.ts](../apps/api/src/modules/auth/auth.routes.ts)) and `GET /me/memberships` ([memberships.routes.ts](../apps/api/src/modules/memberships/memberships.routes.ts)), wired cleanly into [modules/index.ts](../apps/api/src/modules/index.ts) and [app.ts](../apps/api/src/app.ts).
  - Added 8 comprehensive Vitest + Supertest security tests in [auth.test.ts](../apps/api/tests/auth.test.ts) using generated RSA-2048 JWKS fixtures + test repositories/doubles.
Verification results (18 Dec 2026, Windows 11, Node.js `v24.22.1`, npm `11.19.1`, SAM CLI `1.175.0`):
- `npm run typecheck`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run lint`: **PASS** (`@warmbridge/web` + `@warmbridge/api`, zero warnings/errors).
- `npm run test`: **PASS** (`21/21` total: `@warmbridge/web` `5/5` `tsx --test`; `@warmbridge/api` `16/16` across `3` Vitest files — `3` Lambda + `5` health/CORS + `8` auth/RBAC).
- `npm run build`: **PASS** (`@warmbridge/web` Next.js 16.5.3 Turbopack + `@warmbridge/api` `tsc -p tsconfig.build.json`).
- `npm audit --omit=dev`: **PASS** (`found 0 vulnerabilities`).
- `sam validate --lint --template-file infra/template.yaml --region ap-south-1`: **PASS** (`SAM_CLI_TELEMETRY=0`).
- `sam build --template-file infra/template.yaml --build-dir .aws-sam/build`: **PASS** (`SAM_CLI_TELEMETRY=0`, `.aws-sam/build/template.yaml` `2,557` bytes, `.aws-sam/build/WarmBridgeApiFunction/lambda.js` `1,622,971` bytes).
- Packaged `lambda.js` smoke (`Node v24.22.1`): **PASS** (`GET /health` -> `200 ok`; unconfigured `GET /me/memberships` -> `401 UNAUTHORIZED` fail-closed).
- **Not Run / Still Requires Live AWS:**
  - Real AWS Cognito User Pool JWKS/login/`GetUser` execution against provisioned Cognito User Pool.
  - Real AWS DynamoDB `WarmBridgeTable` reads/writes/queries against provisioned DynamoDB table.
  - Node.js 22 exact Lambda runtime execution (`sam local invoke` / Docker unavailable; local runtime is `v24.22.1`).
  - `WB-P3-T07` live AWS deployment (deferred).
Next action: **WB-P4-T02 — Frontend Cognito authentication screens and session integration**.
