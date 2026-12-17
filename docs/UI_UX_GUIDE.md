# UI/UX guide
**Authoritative Design System Specification (`WB-P3-T02A`, 17 Dec 2026).**
Canonical Stitch design system: [warmbridge_design_system.md](../design-references/design-system/warmbridge_design_system.md) | Screen index: [design-references/INDEX.md](../design-references/INDEX.md) | Palette: `https://coolors.co/palette/006ba6-0496ff-ffbc42-d81159-8f2d56`.

---

## 1. Central Implementation Files (`apps/web`)
- Tokens, theme, radii, shadows, typography utilities: [globals.css](../apps/web/src/app/globals.css)
- Font loading & root light-mode shell: [layout.tsx](../apps/web/src/app/layout.tsx)
- UI primitives: [button.tsx](../apps/web/src/components/ui/button.tsx), [input.tsx](../apps/web/src/components/ui/input.tsx), [card.tsx](../apps/web/src/components/ui/card.tsx), [badge.tsx](../apps/web/src/components/ui/badge.tsx)
- Shared components: [icon.tsx](../apps/web/src/components/shared/icon.tsx), [status-pill.tsx](../apps/web/src/components/shared/status-pill.tsx), [metric-card.tsx](../apps/web/src/components/shared/metric-card.tsx), [alert-banner.tsx](../apps/web/src/components/shared/alert-banner.tsx)
- Layout primitives: [containers.tsx](../apps/web/src/components/layout/containers.tsx), [header.tsx](../apps/web/src/components/layout/header.tsx), [sidebar.tsx](../apps/web/src/components/layout/sidebar.tsx), [app-shell.tsx](../apps/web/src/components/layout/app-shell.tsx)

---

## 2. Font Families, Font Loading & Light-Mode Rule
- **Display, headings & titles:** `Plus Jakarta Sans` (weights `600`, `700`) via `--font-heading` / `--font-display`.
- **Body & UI labels:** `Inter` (weights `400`, `500`, `600`) via `--font-sans` / `--font-body` / `--font-label`.
- **Font loading strategy:** Configured via `next/font/google` in `apps/web/src/app/layout.tsx` (`display: "swap"`). Next.js downloads and self-hosts `.woff2` assets into `.next/static/media/` at build time with **zero browser-side Google Fonts CDN requests** at runtime. **Limitation:** `npm run build:web` requires outbound HTTPS access to `fonts.googleapis.com` / `fonts.gstatic.com` during build (never substitute Geist, Roboto, or Arial).
- **Light-mode only:** WarmBridge MVP defines light-mode tokens only (`color-scheme: light`); do not enable automatic dark-mode overrides.

---

## 3. Complete Typography Scale (15 Tokens)
Every `@utility text-*` class in `globals.css` applies font family, size, line-height, weight, and letter-spacing together:

| Utility | Font Family | Size | Line-Height | Weight | Letter-Spacing |
|---|---|---|---|---|---|
| `text-display-xl` | `Plus Jakarta Sans` | `52px` | `60px` | `700` | `-1.2px` |
| `text-display-xl-mobile` | `Plus Jakarta Sans` | `32px` | `38px` | `700` | `-0.6px` |
| `text-display-lg` | `Plus Jakarta Sans` | `40px` | `48px` | `700` | `-0.8px` |
| `text-display-lg-mobile` | `Plus Jakarta Sans` | `28px` | `34px` | `700` | `-0.4px` |
| `text-headline-lg` | `Plus Jakarta Sans` | `34px` | `42px` | `700` | `-0.5px` |
| `text-headline-lg-mobile` | `Plus Jakarta Sans` | `24px` | `30px` | `700` | `-0.3px` |
| `text-headline-md` | `Plus Jakarta Sans` | `24px` | `32px` | `600` | `-0.3px` |
| `text-title-lg` | `Plus Jakarta Sans` | `20px` | `28px` | `600` | `-0.2px` |
| `text-title-md` | `Plus Jakarta Sans` | `16px` | `24px` | `600` | `0px` |
| `text-body-lg` | `Inter` | `18px` | `28px` | `400` | `0px` |
| `text-body-md` | `Inter` | `16px` | `24px` | `400` | `0px` |
| `text-body-sm` | `Inter` | `14px` | `20px` | `400` | `0px` |
| `text-label-lg` | `Inter` | `15px` | `20px` | `600` | `0px` |
| `text-label-md` | `Inter` | `13px` | `18px` | `600` | `0.2px` |
| `text-label-sm` | `Inter` | `12px` | `16px` | `600` | `0.6px` |

- **Numeric typography:** Apply `text-numeric` (`font-variant-numeric: tabular-nums`) to dashboard KPIs, inventory counts, INR amounts, numeric table cells, timestamps, 6-digit OTP codes, and countdown timers.

---

## 4. Color System (30 Explicit Tokens + Semantic Aliases)

### Brand & Semantic Pairs
| Role / Surface Token | Hex | Foreground Pair Token | Hex |
|---|---|---|---|
| `primary-blue` | `#006BA6` | `on-primary-blue` | `#FFFFFF` |
| `primary-tint` | `#E8F2FF` | `on-primary-tint` | `#003353` |
| `bright-blue` | `#0496FF` | `on-bright-blue` | `#0F172A` |
| `bright-blue-tint` | `#EAF1FF` | `on-bright-blue-tint` | `#00325A` |
| `warm-amber` | `#FFBC42` | `on-warm-amber` | `#0F172A` |
| `amber-tint` | `#FFEEDA` | `on-amber-tint` | `#432C00` |
| `raspberry-pink` | `#D81159` | `on-raspberry-pink` | `#FFFFFF` |
| `raspberry-tint` | `#FFECEE` | `on-raspberry-tint` | `#670025` |
| `deep-berry` | `#8F2D56` | `on-deep-berry` | `#FFFFFF` |
| `berry-tint` | `#FFECF0` | `on-berry-tint` | `#630534` |
| `success` | `#15803D` | `on-success` | `#FFFFFF` |
| `success-tint` | `#DCFCE7` | `on-success-tint` | `#14532D` |

### Light-Mode Neutrals (6 Tokens)
- `light-surface`: `#FFFFFF`
- `light-surface-subtle`: `#F8FAFC`
- `light-on-surface`: `#0F172A`
- `light-on-surface-muted`: `#475569`
- `light-border`: `#E2E8F0`
- `light-border-strong`: `#CBD5E1`

### Semantic Status Mapping (No Independent Warning/Error Hexes)
- **Warning / Pending / Attention:** `warm-amber` + `amber-tint` (`#FFBC42` / `#FFEEDA`)
- **Error / Urgent / Destructive:** `raspberry-pink` + `raspberry-tint` (`#D81159` / `#FFECEE`)
- **Success / Completed:** `success` + `success-tint` (`#15803D` / `#DCFCE7`)
- **Informational / Active:** `primary-blue` / `bright-blue` families (`#006BA6` / `#E8F2FF`, `#0496FF` / `#EAF1FF`)

---

## 5. Spacing, Layout Dimensions, Breakpoints & Containers

### Custom Spacing Tokens (9 Tokens, 4px/8px Grid)
`xs: 4px`, `sm: 8px`, `md: 12px`, `base: 16px`, `lg: 24px`, `xl: 32px`, `2xl: 48px`, `3xl: 64px`, `4xl: 96px` (exposed in Tailwind v4 as `--spacing-wb-xs`..`--spacing-wb-4xl` and CSS vars `--space-xs`..`--space-4xl` so `max-w-sm`..`max-w-7xl` container widths never collide).

### Page Padding & Section Rhythm
- **Public & marketing (`PublicPageContainer`):** `px-wb-base` (`16px`) mobile; `lg:px-wb-xl` (`32px`) desktop (`max-w-7xl` = `1280px`). Landing section vertical padding (`PublicSection`): `64px` (`py-wb-3xl`) mobile/tablet, `96px` (`lg:py-wb-4xl`) desktop.
- **Authenticated dashboards (`DashboardContent`):** `p-wb-base` (`16px`) mobile, `lg:p-wb-xl` (`32px`) desktop; main vertical stack `gap-wb-md` (`12px`) mobile, `lg:gap-wb-xl` (`32px`) desktop; major panel grid (`DashboardPanelGrid`) `gap-wb-lg` (`24px`); metric card grid (`MetricCardGrid`) `gap-wb-md` (`12px`) or `gap-wb-sm` (`8px`).
- **Authentication pages (`AuthPageContainer`):** `px-wb-base` (`16px`), `sm:px-wb-xl` (`32px`), `lg:px-wb-3xl` (`64px`), `py-wb-xl` (`32px`).

### Shell Dimensions & Breakpoints
- **Header (`AppHeader`):** `64px` (`h-16`) mobile, `80px` (`lg:h-20`) desktop.
- **Sidebar (`DesktopSidebar` / `MobileDrawer`):** Desktop persistent `256px` (`lg:w-64`), `p-wb-lg` (`24px`), `min-h-screen`, visible at `lg` (`1024px+`). Mobile slide-over drawer `288px` (`w-72`), `p-wb-lg` (`24px`), keyboard `Escape` + focus return.
- **Breakpoints (Tailwind defaults):** `sm: 640px`, `md: 768px`, `lg: 1024px`, `xl: 1280px`. Reference viewports: `1440px` desktop, `390px` mobile.
- **Container Max-Widths (Standard Tailwind `--container-*` values, distinct from spacing tokens):**
  - Public: `max-w-7xl` (`1280px`)
  - Multi-column dashboards: `max-w-6xl` (`1152px`)
  - Focused detail/task flows: `max-w-5xl` (`1024px`) / `max-w-4xl` (`896px`)
  - Auth form column & confirmation modals: `max-w-sm` (`384px`) mobile / `max-w-md` (`448px`) desktop

---

## 6. Radii, Shadows, Components & Icon Sizes

### Border Radii (7 Custom Tokens)
- `rounded-sm`: `4px` (small accents)
- `rounded-default` (`--radius-default` / `--radius` = `8px`): `8px` (inputs, `44x44` icon buttons, small containers; note Tailwind v4 built-in `.rounded` remains `4px`, so use `rounded-default` for `8px`)
- `rounded-btn`: `10px` (buttons, sidebar nav items)
- `rounded-md`: `12px` (alert banners, icon badges, inner sub-cards)
- `rounded-lg`: `16px` (standard cards, tables, modals/dialogs)
- `rounded-xl`: `24px` (large feature containers)
- `rounded-full`: `9999px` (status pills, avatars, step indicators)

### Shadows (2 Variants)
- **Card Default (`shadow-sm` / `shadow-card`):** `0 1px 2px 0 rgb(0 0 0 / 0.05)` (matches actual Stitch HTML cards).
- **Documented Two-Layer Elevation (`shadow-elevated`):** `0 1px 3px rgba(15, 23, 42, 0.06), 0 4px 12px rgba(15, 23, 42, 0.04)`.
- No heavy drop shadows, `backdrop-blur`, or glassmorphism.

### Component Sizing & Icons (`lucide-react`, 2px stroke)
- **Buttons (`Button`):** Padding-derived sizing (no universal fixed height):
  - `default`: `px-wb-lg py-wb-md rounded-btn text-label-lg` (`24px` × `12px`, ~44px)
  - `hero`: `px-wb-xl py-wb-base rounded-btn text-label-lg` (`32px` × `16px`, ~52px)
  - `action` / `action-sm`: `px-wb-lg py-wb-sm` (`24px` × `8px`) or `px-wb-md py-wb-sm` (`12px` × `8px`), `text-label-md`
  - `compact` / `compact-tight`: `px-wb-md py-wb-xs` (`12px` × `4px`) or `px-wb-sm py-wb-xs` (`8px` × `4px`), `text-label-sm`
  - `icon`: `size-11 rounded-default` (`44px` × `44px`, accessible label required)
- **Inputs (`Input`, `PasswordInput`, `SearchInput`):**
  - Standard/Auth: `px-wb-base py-wb-md rounded-default text-body-md` (`16px` × `12px`, ~48px)
  - Password reveal: `pl-wb-base pr-12 py-wb-md` (`16px` left, `48px` right, `12px` vertical)
  - Compact search: `pl-9 pr-wb-md py-wb-sm text-body-sm` (`36px` left pad, `8px` vertical)
- **Cards (`Card`):** `standard` (`p-wb-base lg:p-wb-lg`, `24px` desktop / `16px` mobile), `feature` (`p-wb-base lg:p-wb-xl`, `32px` desktop / `16px` mobile), `compact` (`p-wb-base`, `16px`).
- **Icon Sizes (`ICON_SIZES`):** `badge: 14px`, `ui: 16px`, `header: 20px`, `feature: 24px`, `empty: 32px`. No emoji replacements.

### Reusable Component Usage Example
```tsx
<DashboardContent size="wide">
  <MetricCardGrid>
    <MetricCard label="Blankets Available" value={4} icon={Package} tone="primary" />
  </MetricCardGrid>
  <Card padding="standard" spacing="tight">
    <StatusPill label="IN_TRANSIT" tone="info" icon={Truck} />
    <Button variant="default" size="action">Confirm Handover</Button>
  </Card>
</DashboardContent>
```

---

## 7. Mandatory Design Fidelity Rules (All Future Screens)
1. Read `docs/UI_UX_GUIDE.md` before implementing any frontend screen.
2. Locate exact desktop and mobile Stitch references via `design-references/INDEX.md`.
3. Inspect the actual source references before implementing the screen.
4. Reuse centralized WarmBridge design tokens and shared components (`apps/web/src/app/globals.css`, `components/{ui,shared,layout}`).
5. Match original typography, colors, spacing, widths, component dimensions, borders, shadows, icon sizes, and responsive layout.
6. Do not invent conflicting styles or redesign screens without human approval.
7. Rebuild interfaces using native React, HTML, CSS, Tailwind, and Lucide/SVG components.
8. Never embed exported Stitch screenshots or complete HTML documents as production pages.
9. Do not copy Tailwind CDN, Unpkg CDN, or mock Stitch scripts into production.
10. Do not use blurry generated photographs or generated screenshot assets.
11. Approved product requirements (`PRD.md`, `MVP_SCOPE.md`), `API_CONTRACT.md`, and `SECURITY_AND_RBAC.md` take precedence over unsupported Stitch features.
12. Verify desktop (`1440px`), sidebar breakpoint (`1024px`), and mobile (`390px`) rendering after implementing each meaningful screen.
13. Record unresolved visual discrepancies in `PROGRESS.md`/`AI_HANDOFF.md` rather than claiming pixel-perfect fidelity without evidence.
