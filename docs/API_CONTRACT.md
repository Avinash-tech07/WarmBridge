# API contract
**Approved v1 contract (17 Dec 2026, WB-P1-T04), ready for Phase 3/4 implementation.**

## Transport, Auth & Conventions
- **Protocol & Format:** HTTPS, JSON (`application/json`). Webhook route (`POST /payments/webhook`) validates raw request body before JSON parsing.
- **Authentication:** `Authorization: Bearer <CognitoAccessToken>` (`token_use === "access"`, validated against Cognito JWKS, `iss`, `exp`, `client_id`). Server calls Cognito `GetUser` (requires `aws.cognito.signin.user.admin` scope) on `/auth/profile-sync` and `/memberships/invitations/accept` to verify `email` (`email_verified === true`) and profile attributes.
- **Tenant Context:** Protected organisation operations read `X-Organisation-Id` as an untrusted candidate context selector. Backend verifies active membership and entity ownership against DynamoDB base records; cross-tenant access returns `403` or `404` (avoiding existence leaks).
- **Idempotency:** Inventory and payment client mutations require `Idempotency-Key` header (UUID/opaque string <= 128 chars), bound to `(actorId, orgScope, operation, requestHash)`. Replays with matching `requestHash` return the stored response without re-executing mutations; same key with different payload returns `409 IDEMPOTENCY_CONFLICT`.
- **Pagination:** List endpoints accept `?limit=20&cursor=<opaqueBase64>` (`1 <= limit <= 100`, default `20`) and optional `?status=...` filter; return `{ data: { items: [...], nextCursor: string | null } }`.
- **Success Envelope:** `200 OK` (reads/actions) or `201 Created` (creates): `{ data: ... }`.
- **Error Envelope:** `{ error: { code, message, requestId, details? } }`.
  - Status & Codes: `400 VALIDATION_ERROR` / `OTP_INVALID` / `OTP_EXPIRED`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT` / `STOCK_INSUFFICIENT` / `IDEMPOTENCY_CONFLICT` / `OTP_NOT_REQUESTED` / `OTP_ALREADY_ACTIVE`, `429 RATE_LIMITED` / `OTP_LOCKED`, `500 INTERNAL_ERROR`, `502 LOCATION_PROVIDER_ERROR`, `503 LOCATION_PROVIDER_UNCONFIGURED`.
- **Identifiers & Quantities:** All IDs are opaque strings. Quantities are integers `> 0` (`acceptedQty`/`rejectedQty` may be `0` provided `acceptedQty + rejectedQty === receivedQty > 0`). Primary MVP category: `"blankets"`.

## P0 Endpoints

### Health, Auth & Uploads
| Method & Path | Input (Body / Query) → Response `data` | Authorization |
|---|---|---|
| `GET /health` | none → `{ status: "ok", timestamp }` | Public (no internal secrets/details) |
| `POST /auth/profile-sync` | `{}` (attributes read from Cognito `GetUser`, optional fallback `{ name?, phone? }`) → `{ user, avatarUrl, avatarExpiresAt }` (preserves existing profile edits) | Authenticated (all 6 roles) |
| `GET /me/memberships` | none → `{ items: Membership[] }` | Authenticated (own memberships across orgs) |
| `GET /me/profile` | none → `{ user, avatarUrl, avatarExpiresAt }` (`hasAvatar: boolean`, omits raw `avatarKey`) | Authenticated (all 6 roles; own profile only) |
| `PATCH /me/profile` | `{ name?, phone?, address?, placeProofToken?, expectedVersion? }` → `{ user, avatarUrl, avatarExpiresAt }` (`403` on protected role/email/identity fields; `409` on version conflict) | Authenticated (all 6 roles; own profile only) |
| `POST /me/avatar/presign` | `{ contentType: "image/jpeg"\|"image/png"\|"image/webp", sizeBytes: 1..3145728 }` → `{ uploadId, s3Key, uploadUrl, expiresAt }` (`profile-avatars/<userId>/...`) | Authenticated (all 6 roles; own avatar only) |
| `POST /me/avatar/confirm` | `{ uploadId }` → `{ user, avatarUrl, avatarExpiresAt }` (validates owner, `<=3 MB`, Content-Type, & JPEG/PNG/WebP magic bytes; cleans up prior avatar) | Authenticated (all 6 roles; own upload only) |
| `DELETE /me/avatar` | none → `{ user, avatarUrl: null, avatarExpiresAt: null }` (clears DynamoDB key & deletes S3 object) | Authenticated (all 6 roles; own avatar only) |
| `GET /me/avatar` | none → `{ avatarUrl, expiresAt }` | Authenticated (all 6 roles; own avatar only) |
| `GET /locations/suggestions` | `?q=<3..200 chars>` → `{ items: AddressSuggestion[] }` (`5` max, India `IND` Places V2, `30 req/min` user rate limit + 60s cache) | Authenticated (all 6 roles) |
| `POST /locations/resolve` | `{ placeId }` → `{ address: GeoAddress, placeType, approximateReason?, placeProofToken }` (uses `GetPlace` with `IntendedUse: "Storage"`) | Authenticated (all 6 roles) |
| `POST /uploads/presign` | `{ purpose: "NGO_EVIDENCE", contentType: "image/jpeg"\|"image/png"\|"application/pdf", sizeBytes: 1..5242880 }` → `{ uploadId, s3Key, uploadUrl, expiresAt }` | Authenticated effective `DONOR` (zero `ACTIVE` specialized roles; returns `403 FORBIDDEN` for specialized accounts) |
| `GET /uploads/:uploadId/download` | none → `{ downloadUrl, expiresAt }` | Owning uploader (`PROFILE_AVATAR` or `NGO_EVIDENCE`), or `SUPER_ADMIN` (`NGO_EVIDENCE` only — avatars remain owner-only) |

### NGO Onboarding & Platform Review
| Method & Path | Input → Response `data` | Authorization |
|---|---|---|
| `POST /organisations/applications` | `{ name, registrationType?, registrationNumber?, representative, contact, address, evidenceKeys: string[] }` → `{ organisation }` (`201`) | Effective `DONOR` only (`403` for active specialized roles; `409` if non-rejected NGO already exists; atomic `ORG_OWNERSHIP` lock; validates S3 objects <=5 MB & magic bytes) |
| `GET /organisations/applications/me` | `?limit&cursor` → `{ items, nextCursor }` | Authenticated (own applications) |
| `POST /organisations/:orgId/resubmit` | `{ name?, registrationType?, registrationNumber?, representative?, contact?, address?, evidenceKeys? }` → `{ organisation }` | Effective `DONOR` (`APPLICANT` owning org in `NEEDS_INFO`; `403` if active specialized role exists) |
| `GET /admin/organisations` | `?status&limit&cursor` → `{ items, nextCursor }` | `SUPER_ADMIN` |
| `POST /admin/organisations/:orgId/review` | `{ decision: "APPROVE"\|"REJECT"\|"NEEDS_INFO"\|"SUSPEND", reason? }` → `{ organisation, membership? }` | `SUPER_ADMIN` (`reason` required for `REJECT`/`NEEDS_INFO`/`SUSPEND`; `APPROVE` returns `409` if applicant already holds an active specialized role) |

### Public Discovery, Centres, Shelters & Memberships
| Method & Path | Input → Response `data` | Authorization |
|---|---|---|
| `GET /public/centres` | `?limit&cursor` → `{ items: PublicCentre[], nextCursor }` | Public / `DONOR` (`APPROVED` org + `ACTIVE` centre only, no PII) |
| `GET /organisations/:orgId` | none → `{ organisation }` | `SUPER_ADMIN` or active org member (applicant if own pending/rejected) |
| `POST /organisations/:orgId/centres` | `{ name, address, city }` → `{ centre }` (`201`) | `NGO_ADMIN` (own `APPROVED` org) |
| `GET /organisations/:orgId/centres` | `?limit&cursor` → `{ items, nextCursor }` | Active member of own `APPROVED` org |
| `POST /organisations/:orgId/shelters` | `{ name, address, city }` → `{ shelter }` (`201`) | `NGO_ADMIN` (own `APPROVED` org) |
| `GET /organisations/:orgId/shelters` | `?limit&cursor` → `{ items, nextCursor }` | Active member of own `APPROVED` org |
| `POST /memberships/invitations` | `{ email, role: "NGO_ADMIN"\|"CENTRE_MANAGER"\|"SHELTER_MANAGER"\|"VOLUNTEER", scopeId }` → `{ invitation, inviteToken }` (`201`; 24h TTL) | `NGO_ADMIN` (`X-Organisation-Id` `APPROVED`; valid scopeId for role) |
| `GET /memberships/invitations` | `?status&limit&cursor` → `{ items, nextCursor }` | `NGO_ADMIN` (`X-Organisation-Id`) |
| `POST /memberships/invitations/accept` | `{ token }` → `{ membership }` | Effective `DONOR` only (`403` if caller already holds an active specialized role); Cognito `GetUser` `email_verified=true` must match invite email; `409` if already used/revoked |
| `POST /volunteer-applications` | `{ organisationId, availability, transport? }` → `{ application }` (`201`) | Effective `DONOR` only (`403` for active specialized roles; `409` on duplicate active/pending application; `organisationId` must be `APPROVED`) |
| `GET /volunteer-applications` | `?status&limit&cursor` → `{ items, nextCursor }` | `NGO_ADMIN` (`X-Organisation-Id`), or own via `?mine=true` |
| `POST /volunteer-applications/:applicationId/review` | `{ decision: "APPROVE"\|"REJECT", reason? }` → `{ application, membership? }` | `NGO_ADMIN` (`X-Organisation-Id`; `APPROVE` returns `409` if applicant already holds an active specialized role) |
| `GET /memberships` | `?role&status&limit&cursor` → `{ items, nextCursor }` | `NGO_ADMIN` (`X-Organisation-Id`) |
| `POST /memberships/:membershipId/status` | `{ status: "ACTIVE"\|"SUSPENDED"\|"REVOKED", reason? }` → `{ membership }` | `NGO_ADMIN` (`X-Organisation-Id`; cannot revoke last active `NGO_ADMIN` or `SUPER_ADMIN`) |

### Donations & Inventory
| Method & Path | Input → Response `data` | Authorization |
|---|---|---|
| `POST /donations/pledges` | `{ organisationId, centreId, category, pledgedQty, origin }` → `{ donation }` (`201`) | Effective `DONOR` only (`403 FORBIDDEN` for active specialized roles); target org `APPROVED` & centre `ACTIVE` |
| `POST /donations/:donationId/cancel` | `{ reason? }` → `{ donation }` | Effective `DONOR` owning pledge in `PLEDGED` status (`403 FORBIDDEN` for active specialized roles) |
| `GET /donations` | `?centreId&status&mine&limit&cursor` → `{ items, nextCursor }` | `DONOR` (`mine=true`), `NGO_ADMIN` (`X-Organisation-Id`), `CENTRE_MANAGER` (assigned centre) |
| `POST /centres/:centreId/donations/walk-in` | `{ category, receivedQty, acceptedQty, rejectedQty, donorNote? }` → `{ donation, balance }` (`201`) | Assigned `CENTRE_MANAGER` (`X-Organisation-Id`) |
| `POST /donations/:donationId/inspect-and-receive` | `{ receivedQty, acceptedQty, rejectedQty }` → `{ donation, balance }` | Assigned `CENTRE_MANAGER` (`X-Organisation-Id`; donation must be `PLEDGED`) |
| `GET /inventory` | `?centreId&category` → `{ items: InventoryBalance[] }` | `NGO_ADMIN` (`X-Organisation-Id`) or assigned `CENTRE_MANAGER` |
| `GET /inventory/movements` | `?centreId&category&limit&cursor` → `{ items, nextCursor }` | `NGO_ADMIN` (`X-Organisation-Id`) or assigned `CENTRE_MANAGER` |

### Shelter Requests & Allocations
| Method & Path | Input → Response `data` | Authorization |
|---|---|---|
| `POST /shelter-requests` | `{ shelterId, category, requestedQty }` → `{ request }` (`201`) | Assigned `SHELTER_MANAGER` (`X-Organisation-Id`) |
| `GET /shelter-requests` | `?shelterId&status&limit&cursor` → `{ items, nextCursor }` | `NGO_ADMIN` (`X-Organisation-Id`) or assigned `SHELTER_MANAGER` |
| `POST /shelter-requests/:requestId/review` | `{ decision: "APPROVE"\|"PARTIALLY_APPROVE"\|"REJECT", approvedQty?, reason? }` → `{ request }` | `NGO_ADMIN` (`X-Organisation-Id`; `approvedQty <= requestedQty`) |
| `POST /shelter-requests/:requestId/cancel` | `{ reason? }` → `{ request }` | Assigned `SHELTER_MANAGER` or `NGO_ADMIN` (cancels unallocated remaining qty only) |
| `POST /allocations/suggestions` | `{ requestId }` → `{ request, remainingQty, sources: [{ centreId, centreName, available }] }` | `NGO_ADMIN` (`X-Organisation-Id`) |
| `POST /allocations` | `{ requestId, centreId, quantity }` → `{ allocation, task, balance, request }` (`201`) | `NGO_ADMIN` (`X-Organisation-Id`; atomic reserve) |
| `GET /allocations` | `?requestId&centreId&status&limit&cursor` → `{ items, nextCursor }` | `NGO_ADMIN` (`X-Organisation-Id`) |
| `POST /allocations/:allocationId/cancel` | `{ reason? }` → `{ allocation, task, balance, request }` | `NGO_ADMIN` (`X-Organisation-Id`; only while `RESERVED` / pre-handover) |

### Pickups & Delivery Verification (`:taskId` consistently)
| Method & Path | Input → Response `data` | Authorization |
|---|---|---|
| `GET /pickups` | `?status&mine&limit&cursor` → `{ items: PickupTask[], nextCursor }` | Active `VOLUNTEER`, `NGO_ADMIN`, `CENTRE_MANAGER` (centre-scoped), or `SHELTER_MANAGER` (shelter-scoped) in `X-Organisation-Id` |
| `POST /pickups/:taskId/claim` | `{ origin }` → `{ task }` | Active `VOLUNTEER` (`X-Organisation-Id`); sets 2h `claimExpiresAt` |
| `POST /pickups/:taskId/release` | `{ reason? }` → `{ task }` | Claiming `VOLUNTEER` or `NGO_ADMIN` (`X-Organisation-Id`); only while `CLAIMED` (never `IN_TRANSIT`) |
| `POST /pickups/:taskId/confirm-handover` | none → `{ task, allocation, balance }` | Assigned `CENTRE_MANAGER` (`X-Organisation-Id`; transitions `CLAIMED → IN_TRANSIT`) |
| `GET /deliveries/:taskId/otp-status` | none → `{ taskId, otpStatus, requestedBy?, requestedAt?, issuedAt?, expiresAt?, attemptCount, maxAttempts, verifiedAt? }` | Assigned `VOLUNTEER`, destination `SHELTER_MANAGER`, or `NGO_ADMIN` (`X-Organisation-Id`); returns non-secret OTP workflow state only (never returns plaintext OTP or `otpHash`) |
| `POST /deliveries/:taskId/request-otp` | none → `{ taskId, status, requestedBy, requestedAt, expiresAt? }` | Assigned `VOLUNTEER` only (`X-Organisation-Id`, `Idempotency-Key`); requires task `IN_TRANSIT`; records arrival request (`REQUESTED`) without generating or exposing OTP |
| `POST /deliveries/:taskId/generate-otp` | `{ regenerate? }` → `{ taskId, code, expiresAt, regenerated }` | Destination `SHELTER_MANAGER` only (`X-Organisation-Id`, `Idempotency-Key`); requires `REQUESTED` (or `ACTIVE` with `regenerate: true`); issues 6-digit OTP (10m TTL, max 5 attempts) exclusively to destination shelter manager |
| `POST /deliveries/:taskId/verify` | `{ otp }` → `{ task, allocation, request, balance }` | Assigned `VOLUNTEER` only (`X-Organisation-Id`, `Idempotency-Key`); verifies Shelter-generated OTP & completes delivery (`IN_TRANSIT → DELIVERED`) atomically |

### Payments (Razorpay Test Mode, Separate Ledger), Analytics & Audit
| Method & Path | Input → Response `data` | Authorization |
|---|---|---|
| `POST /payments/orders` | `{ organisationId, amount, currency: "INR" }` (`100 <= amount <= 5000000` paise, i.e., ₹1–₹50,000) → `{ payment, providerOrder }` (`201`) | Effective `DONOR` only (`403 FORBIDDEN` for active specialized roles); `organisationId` must be `APPROVED` |
| `POST /payments/verify` | `{ orderId, paymentId, signature }` → `{ payment }` | Owning effective `DONOR` (`403 FORBIDDEN` for active specialized roles); constant-time HMAC signature verified server-side |
| `POST /payments/webhook` | Raw Razorpay JSON body + `X-Razorpay-Signature` + `X-Razorpay-Event-Id` → `{ received: true }` | Public endpoint authenticated strictly by Razorpay webhook signature + event deduplication |
| `GET /payments` | `?mine&limit&cursor` → `{ items, nextCursor }` | `DONOR` (`mine=true`) or `NGO_ADMIN` (`X-Organisation-Id`) |
| `GET /analytics/overview` | `?centreId&shelterId` → `{ counts }` (pledges, stock buckets, requests, tasks, test payment totals) | `NGO_ADMIN`, `CENTRE_MANAGER`, or `SHELTER_MANAGER` (`X-Organisation-Id`, scoped) |
| `GET /audit-events` | `?limit&cursor` → `{ items, nextCursor }` | `NGO_ADMIN` (`X-Organisation-Id`) or `SUPER_ADMIN` (`PLATFORM`) |

## Improvement 03/11 HTTP and WebSocket additions

All new HTTP endpoints require a Cognito bearer access token. Responses use the existing data envelope with no-store caching. Organisation actions require X-Organisation-Id. Financial and inventory actions retain Idempotency-Key semantics. Ephemeral ticket issuance, receipt updates, location operations and subscription control use their own single-use, version or ordering checks.

| Operation | Input and response |
|---|---|
| POST /realtime/ticket | Empty object returns a 45-second single-use ticket. |
| GET /notifications | Optional limit (default 20, maximum 50) and encoded cursor return items, unread over latest 100 and nextCursor. |
| GET /notifications/unread-count | Returns unread for the same bounded window. |
| POST /notifications/:id/read and POST /notifications/read-all | Encode noticeId as one path segment. Owner-only read state. |
| POST /centres/nearby | Donor submits numeric latitude and longitude in JSON. Fixed 10 km radius. Returns verified active facilities, location and distanceKm in ascending order. |
| PATCH /organisations/:orgId/centres/:id/location or /organisations/:orgId/shelters/:id/location | Own approved NGO admin sends location, placeProofToken, expectedUpdatedAt and optional pin. Creation accepts the same geodata without expectedUpdatedAt. |
| POST /pickups/discovery | Volunteer selects a temporary alert origin as latitude and longitude. |
| GET /pickups?status=AVAILABLE&lat=…&lng=… | Volunteer receives nearby tasks including reclaimable expired claims, distanceKm and available facility locations. Default volunteer list returns assigned tasks. |
| GET /pickups/:taskId | Assigned volunteer, own NGO admin or matching centre/shelter manager. |
| GET /tracking/tasks/:taskId | Phase-authorized task, facility and volunteer display details, sharing and latest position or null. |
| POST /tracking/tasks/:taskId/start | Assigned volunteer obtains sessionId for the current phase. |
| POST /tracking/tasks/:taskId/location | sessionId, latitude, longitude, accuracyMeters and ISO observedAt. Server adds receivedAt. |
| POST /tracking/tasks/:taskId/stop | sessionId stops the publishing session and removes the fix. |

The origin field is an object containing latitude and longitude. It is required for new pledges and eligible claims. Monetary donations are unchanged. Suspended organisations are flagged with organisationSuspended in GET /me/memberships.

Connect to the stack WebSocketUrl with ?ticket= followed by the encoded ticket. No bearer tokens in URLs. The authenticated connection implicitly receives its user invalidations. Send JSON with action subscribe plus orgId and taskId to follow one active assignment. Unsubscribe or ping with just the lowercase action. The server sends a type field only, one of membership.changed, notification.created, notification.read, pickup.changed or tracking.changed. Refetch current REST data. See [REALTIME](REALTIME.md) for retries and limits.
