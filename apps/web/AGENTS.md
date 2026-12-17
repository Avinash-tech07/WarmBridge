<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## WarmBridge Frontend Design Fidelity Rules

- Always read `../../docs/UI_UX_GUIDE.md` and locate the screen's desktop/mobile references in `../../design-references/INDEX.md` before coding any frontend screen.
- Reuse centralized tokens in `src/app/globals.css`, fonts in `src/app/layout.tsx`, and shared components in `src/components/{ui,shared,layout}/`. Do not invent arbitrary colors, spacing, radii, shadows, or typography sizes.
- Rebuild cleanly in React/TypeScript/Tailwind/shadcn/ui/`lucide-react` — never embed exported Stitch HTML or CDN scripts, and never redesign screens without human approval.
- Approved product scope, API contracts, and RBAC rules override unsupported UI items in Stitch exports.
- Verify both desktop (`1440px`) and mobile (`390px`) layouts and checkpoint `../../docs/PROGRESS.md` and `../../docs/AI_HANDOFF.md` before interruption or model switching.
