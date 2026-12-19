import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { roleActionCards } from "../src/components/landing/landing-data";

const WEB_ROOT = path.resolve(__dirname, "..");

test("Donate Money role card uses Active Flow CTA to /donor/donate-money and discloses Test Mode", () => {
  const card = roleActionCards.find((c) => c.id === "role-financial");
  assert.ok(card, "role-financial card must exist");
  assert.equal(card.ctaHref, "/donor/donate-money");
  assert.equal(card.ctaLabel, "Donate Money (Test Mode)");
  assert.match(card.description, /Razorpay Test Mode/i);
  assert.match(card.description, /No Real Money/i);
  assert.match(card.readinessNote, /Razorpay Test Mode/i);
  assert.doesNotMatch(card.readinessNote, /Phase 8/i);

  const volunteerCard = roleActionCards.find((c) => c.id === "role-volunteer");
  assert.ok(volunteerCard);
  assert.doesNotMatch(volunteerCard.readinessNote, /opens next/i);
});

test("Public landing page, footer, and app-shell contain zero stale milestone copy", () => {
  const filesToAudit = [
    "src/app/page.tsx",
    "src/components/landing/landing-data.ts",
    "src/components/layout/public-footer.tsx",
    "src/components/layout/app-shell.tsx",
    "src/components/landing/api-connectivity-status.tsx"
  ];

  const forbiddenPatterns = [
    /Phase\s+\d/i,
    /opens in Phase/i,
    /pickup claiming opens next/i,
    /follow next/i,
    /\bUpcoming\b/i
  ];

  for (const rel of filesToAudit) {
    const content = fs.readFileSync(path.join(WEB_ROOT, rel), "utf8");
    for (const pattern of forbiddenPatterns) {
      assert.equal(
        pattern.test(content),
        false,
        `Found stale copy matching ${pattern} in ${rel}`
      );
    }
  }

  const footer = fs.readFileSync(
    path.join(WEB_ROOT, "src/components/layout/public-footer.tsx"),
    "utf8"
  );
  assert.match(footer, /href="\/donor\/donate-money"/);
  assert.match(footer, /Blankets-only/i);
});

test("WarmBridge replaces default Next.js favicon.ico with custom brand vector icon.svg", () => {
  const legacyFaviconPath = path.join(WEB_ROOT, "src/app/favicon.ico");
  const customIconPath = path.join(WEB_ROOT, "src/app/icon.svg");
  const layoutContent = fs.readFileSync(
    path.join(WEB_ROOT, "src/app/layout.tsx"),
    "utf8"
  );

  assert.equal(
    fs.existsSync(legacyFaviconPath),
    false,
    "Default src/app/favicon.ico must be removed so Next.js template icon is not served"
  );
  assert.equal(
    fs.existsSync(customIconPath),
    true,
    "Custom WarmBridge src/app/icon.svg must exist"
  );

  const svg = fs.readFileSync(customIconPath, "utf8");
  assert.match(svg, /#006BA6/);
  assert.match(svg, /#0496FF/);
  assert.match(svg, /#FFBC42/);

  assert.match(layoutContent, /WarmBridge/);
  assert.match(layoutContent, /\/icon\.svg/);
});
