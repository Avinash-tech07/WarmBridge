---
name: "WarmBridge Design System"
description: "Humanitarian logistics and verified winter-relief coordination design system built on Primary Blue, Warm Amber, and crisp light-mode SaaS clarity."
---

## Overview

WarmBridge is a humanitarian logistics and verified winter-relief coordination platform connecting donors, NGOs, collection centres, shelters, and volunteers. The visual language projects **trustworthy precision**, **humanitarian warmth**, and **operational accountability**—combining the clarity of modern SaaS logistics tools with compassionate, approachable typography and color.

The aesthetic is **Corporate / Modern Minimalism**: generous whitespace, clean `#FFFFFF` and `#F8FAFC` surfaces, crisp `#E2E8F0` borders, and deliberate restraint. It avoids generic charity clichés, excessive gradients, glassmorphism, and cluttered layouts.

## Colors

WarmBridge uses a disciplined five-color brand palette anchored by **Primary Blue** (`#006BA6`) as the dominant structural and action color, paired with **Warm Amber** (`#FFBC42`) as the primary warm humanitarian accent.

- **Primary Blue (`#006BA6`):** Primary buttons, navigation branding, major headings, and core structural anchors. Paired with `#FFFFFF` text.
- **Bright Blue (`#0496FF`):** Interactive highlights, informational callouts, vector illustration accents, and workflow progress indicators. Paired with `#0F172A` dark text when used as a fill.
- **Warm Amber (`#FFBC42`):** Secondary CTAs, donation highlights, and warm humanitarian accents. Paired with `#0F172A` dark text for high contrast.
- **Raspberry Pink (`#D81159`):** Urgent requests, verification alerts, and high-priority accents used sparingly. Paired with `#FFFFFF` text.
- **Deep Berry (`#8F2D56`):** Premium campaign accents, final call-to-action sections, and footer surfaces. Paired with `#FFFFFF` text.

```yaml
colors:
  primary-blue: "#006BA6"
  on-primary-blue: "#FFFFFF"
  primary-tint: "#E8F2FF"
  on-primary-tint: "#003353"
  bright-blue: "#0496FF"
  on-bright-blue: "#0F172A"
  bright-blue-tint: "#EAF1FF"
  on-bright-blue-tint: "#00325A"
  warm-amber: "#FFBC42"
  on-warm-amber: "#0F172A"
  amber-tint: "#FFEEDA"
  on-amber-tint: "#432C00"
  raspberry-pink: "#D81159"
  on-raspberry-pink: "#FFFFFF"
  raspberry-tint: "#FFECEE"
  on-raspberry-tint: "#670025"
  deep-berry: "#8F2D56"
  on-deep-berry: "#FFFFFF"
  berry-tint: "#FFECF0"
  on-berry-tint: "#630534"
  success: "#15803D"
  on-success: "#FFFFFF"
  success-tint: "#DCFCE7"
  on-success-tint: "#14532D"
  light:
    surface: "#FFFFFF"
    surface-subtle: "#F8FAFC"
    on-surface: "#0F172A"
    on-surface-muted: "#475569"
    border: "#E2E8F0"
    border-strong: "#CBD5E1"
```

## Typography

WarmBridge pairs **Plus Jakarta Sans** for headings and display statements with **Inter** for body copy, UI labels, and tabular metrics. Every display and headline level above `32px` provides an explicit `-mobile` counterpart for `390px` viewports.

Icons use crisp, inline SVG Lucide-style outline iconography (`2px` stroke width, rounded caps and joins) rather than icon fonts or rasterized assets.

```yaml
typography:
  display-xl:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 52px
    fontWeight: 700
    lineHeight: 60px
    letterSpacing: -1.2px
  display-xl-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.6px
  display-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 48px
    letterSpacing: -0.8px
  display-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.4px
  headline-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 34px
    fontWeight: 700
    lineHeight: 42px
    letterSpacing: -0.5px
  headline-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.3px
  title-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.6px
```

## Layout & Spacing

Desktop layouts use a **12-column Fixed-Max-Width Grid** (`max-w-[1280px]` centered within a `1440px` viewport) with generous `64px`–`96px` vertical section rhythm. Mobile layouts (`390px`) collapse to a **Single-Column Fluid Grid** with `16px`–`20px` horizontal page margins and comfortable `48px` section spacing. All spacing values strictly follow a `4px`/`8px` base unit.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  base: 16px
  lg: 24px
  xl: 32px
  2xl: 48px
  3xl: 64px
  4xl: 96px
```

## Elevation & Depth

Hierarchy is established primarily through **tonal surface contrast** (`#FFFFFF` cards resting on `#F8FAFC` sections, or `#F8FAFC` panels on `#FFFFFF` sections) and **crisp `1px` `#E2E8F0` borders**, reinforced by subtle, low-opacity ambient shadows (`0 1px 3px rgba(15, 23, 42, 0.06), 0 4px 12px rgba(15, 23, 42, 0.04)`). Glassmorphism (`backdrop-blur`) and heavy drop shadows are avoided.

## Shapes

Cards and structural containers use generous `12px`–`16px` corner radii to feel approachable and modern, while interactive buttons use `8px`–`10px` radii for crisp, SaaS-grade precision. Pill badges and step indicators use `9999px`.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  btn: 10px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are crisp, purposeful, and restrained. Hover and focus state changes on buttons and cards complete in `150ms` using `ease-out`, animating only `transform`, `opacity`, and color properties. Nothing loops decoratively, and `prefers-reduced-motion` is respected.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 240ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Clear, grounded, compassionate, and operationally transparent. Write like a modern humanitarian logistics coordinator—never overly sentimental, never bureaucratic.
- **Capitalisation:** Sentence case for body copy, descriptions, and list items; concise title case for navigation links, section headings, and primary button labels.
- **Action labels:** Verb-first, outcome-oriented labels (`Donate Essentials`, `Become a Volunteer`, `Register Your NGO`, `Donate Money`).
- **Metrics & claims:** All illustrative demo statistics must be explicitly labeled as illustrative demo data and never presented as real-world verified impact.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
