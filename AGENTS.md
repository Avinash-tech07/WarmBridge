# Agent instructions
Read README, PRD, MVP_SCOPE, ARCHITECTURE, DECISIONS, PROGRESS, AI_HANDOFF and relevant data/API/security/UI contract before editing. Inspect `git status --short`, recent commits and existing files. Reconcile discrepancies without destroying work. One task, smallest complete diff; no feature code until Phase 1 approved. No unapproved dependencies, stack, scope or infrastructure changes. Never use Stitch raster screenshots as UI.

## Mandatory Frontend & Design Fidelity Rules
- Before implementing any frontend screen, read [docs/UI_UX_GUIDE.md](docs/UI_UX_GUIDE.md) and locate the exact desktop/mobile Stitch HTML references in [design-references/INDEX.md](design-references/INDEX.md).
- Inspect the relevant desktop and mobile HTML references before coding, and rebuild strictly with native React, TypeScript, Tailwind CSS v4, shadcn/ui, and `lucide-react` using centralized tokens in [globals.css](apps/web/src/app/globals.css) and shared primitives under `apps/web/src/components/`.
- Do not invent conflicting styles, arbitrary tokens, dark-mode palettes, or unauthorized redesigns; never embed exported Stitch HTML pages, CDN scripts, or raster screenshots into production.
- Approved PRD, `API_CONTRACT.md`, and `SECURITY_AND_RBAC.md` take precedence over unsupported Stitch features.
- Verify desktop (`1440px`) and mobile (`390px`) rendering for each meaningful screen and record any unresolved visual discrepancies honestly.

## Backend, Security & Workflow Rules
Enforce backend role and tenant/scope checks, conditional writes and idempotency. Keep payments separate from physical stock. Never expose credentials, OTPs or personal documents. No spending or commit without human approval. Run only actual repo scripts; report commands and PASS/FAIL/NOT RUN. Stop after two failed attempts on the same issue and record evidence. Update PROGRESS and AI_HANDOFF after each task and before limits/model switches; DECISIONS only for approved changes, otherwise record none. Give diff, verification and proposed commit; await review. Never reset/stash/delete uncommitted work without approval.
