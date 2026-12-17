# UI/UX guide
**Phase 2 design handoff complete (17 Dec 2026, WB-P2-T09); final Phase 2 acceptance pending human review.**

## Approved Brand Palette & Design Tokens
Canonical design system: [warmbridge_design_system.md](../design-references/design-system/warmbridge_design_system.md) (Palette: `https://coolors.co/palette/006ba6-0496ff-ffbc42-d81159-8f2d56`).

- **Brand Palette:**
  - Primary Blue: `#006BA6` (text `#FFFFFF`; tint `#E8F2FF` / `#003353`)
  - Bright Blue: `#0496FF` (text `#0F172A`; tint `#EAF1FF` / `#00325A`)
  - Warm Amber: `#FFBC42` (text `#0F172A`; tint `#FFEEDA` / `#432C00`)
  - Raspberry Pink: `#D81159` (text `#FFFFFF`; tint `#FFECEE` / `#670025`)
  - Deep Berry: `#8F2D56` (text `#FFFFFF`; tint `#FFECF0` / `#630534`)
- **Supporting Tokens (verified 100% consistent across `warmbridge_design_system.md` and all 104 HTML exports):**
  - Surfaces & Text: Background `#F8FAFC`, White `#FFFFFF`, Primary text `#0F172A`, Secondary text `#475569`, Borders `#E2E8F0` (strong `#CBD5E1`)
  - Semantic Success: `#15803D` (tint `#DCFCE7` / `#14532D`)
  - Typography: Headings `Plus Jakarta Sans`, Body/metrics `Inter`
  - Icons: `Lucide` (`lucide-react` in Next.js, 2px stroke)
  - Radii: Cards `12px`–`16px` (`md: 12px`, `lg: 16px`), Buttons `8px`–`10px` (`DEFAULT: 8px`, `btn: 10px`), Pills `9999px`
  - Layout: Desktop `max-w-[1280px]` 12-col grid (`1440px` reference); Mobile single-column (`390px` reference) with `16px`–`20px` margins; 4px/8px spacing scale.
- **Discrepancy Note:** `warmbridge_design_system.md` references `@components/*.html` sticker sheets not present in the export; implement shared primitives directly in `apps/web` using shadcn/ui + Tailwind tokens.

## Screen Inventory & Reference Index
Full 52-group mapping (104 HTML references + 1 design system doc = 105 original files): [design-references/INDEX.md](../design-references/INDEX.md).
- `design-references/public/` (2 groups): Landing, NGO Directory
- `design-references/authentication/` (6 groups): Login, Create Account, Email Verification, Forgot/Reset Password, Welcome, Role & Org Switcher (+ add `/invitations/accept` in code)
- `design-references/donor/` (6 groups): Dashboard, Physical Pledge, Money Donation (Razorpay Test Mode), My Donations, Tracking, Confirmation
- `design-references/ngo-admin/` (10 groups): Registration, Application Status, Admin Overview, Collection Centres, Shelters, Volunteers, Inventory, Shelter Requests, Allocations & Deliveries, Financial Ledger
- `design-references/collection-centre/` (7 groups): Dashboard, Incoming Donations, Walk-in Donation, Inspection & Receiving, Centre Inventory, Volunteer Pickups, Confirm Handover
- `design-references/shelter/` (7 groups): Dashboard, Submit Request, My Requests, Request Tracking, Incoming Deliveries, OTP Verification, Delivery History
- `design-references/volunteer/` (8 groups): Application, Application Status, Dashboard, Available Pickups, Active Pickup, In-Transit Delivery, Delivery OTP, Delivery History
- `design-references/super-admin/` (6 groups, P1 UI polish / P0 functionality): Platform Overview, NGO Review Queue, Application Details, Decision States, Organisation Management, Audit Logs

## Reusable Component Strategy (`apps/web`)
Build one unified Next.js App Router codebase using shared Tailwind tokens and shadcn/ui primitives:
1. **Public navigation:** Sticky responsive header (`WarmBridge` mark, `Browse Centres`, `Register NGO`, `Sign In`, `Get Started`) + clean footer.
2. **Authenticated dashboard shell:** Single layout wrapping top bar (active role/org indicator, workspace switcher link, sign out), responsive main canvas (`max-w-[1280px]`), and `X-Organisation-Id` context provider.
3. **Role-based sidebar:** Config-driven navigation map keyed by active role (`DONOR`, `APPLICANT`, `NGO_ADMIN`, `CENTRE_MANAGER`, `SHELTER_MANAGER`, `VOLUNTEER`, `SUPER_ADMIN`); omit unsupported `Profile Settings` / `Organisation Settings` mutation links.
4. **Mobile navigation:** Collapsible drawer / bottom-bar pattern matching `390px` exports (`44px+` touch targets, `aria-label`, keyboard escape).
5. **Buttons & forms:** Typed React Hook Form + Zod wrappers around shadcn `Button`, `Input`, `Select`, `Textarea`, `FileUpload` (5 MB JPEG/PNG/PDF validation, `Idempotency-Key` submission guard, disabled pending state).
6. **Data tables:** Shared responsive table with desktop columns / mobile stacked card fallback, server cursor pagination (`limit`/`nextCursor`), and status filter tabs.
7. **Statistic cards:** Compact KPI cards (`tabular-nums`, semantic icon badge, label, value, explicit demo label where illustrative).
8. **Status badges:** Centralized status-to-token map (`PENDING_REVIEW`, `NEEDS_INFO`, `APPROVED`, `REJECTED`, `SUSPENDED`, `PLEDGED`, `ACCEPTED`, `PARTIALLY_ACCEPTED`, `RESERVED`, `CLAIMED`, `IN_TRANSIT`, `DELIVERED`, `SUCCESS`, `FAILED`).
9. **Confirmation dialogs:** Accessible `AlertDialog` for irreversible/sensitive actions (handover, allocation cancel before handover, claim release, NGO decision, suspend membership).
10. **Progress timelines:** Reusable vertical/horizontal stepper for donation receipt, request fulfillment, and pickup-to-delivery state journeys.
11. **OTP components:** Volunteer read-once 6-digit OTP card with 10-minute countdown (`POST /deliveries/:taskId/code`) and shelter 6-digit numeric input + remaining-attempts (`max 5`) error handling (`POST /deliveries/:taskId/verify`).
12. **Loading, empty, error & success states:** Shared `PageSkeleton`, `EmptyState` (icon + CTA), `ErrorBanner` (displays API `requestId`), and `SuccessBanner` / toast feedback.

## Critical Implementation Rules
- Stitch HTML files are **visual references only**—never embed exported HTML files, complete screenshots, or CDN scripts (`cdn.tailwindcss.com`, `unpkg.com/lucide`, Google Fonts `<link>` boilerplate) into production pages.
- Rebuild all UI in native React, TypeScript, Tailwind CSS, shadcn/ui, and `lucide-react` inside one unified app (no per-role separate apps).
- Enforce `API_CONTRACT.md`, `MVP_SCOPE.md`, and `SECURITY_AND_RBAC.md` strictly: constrain public discovery to `GET /public/centres` (`blankets`, no shelters/verification PII), avoid uncontracted walk-in donor PII, sequence review → allocation calls properly, and never implement unsupported Stitch features.
