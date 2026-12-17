# Synko — Brand & Logo Usage Guide

## Concept — Interlock
The **Synko** symbol is a geometric **S** constructed from two identical 180°-rotated stepped halves separated by a 45° diagonal channel. The two mirrored halves represent humans and AI coding agents moving in lockstep across one shared control plane.

- **Geometry:** Strict `0° / 45° / 90°` angles on a `256 × 256` grid (stroke weight `40u` vertical / `38u` optical horizontal).
- **Wordmark:** Custom geometric sans-serif `"Synko"` constructed purely as vector paths (no `<text>` dependencies).

---

## Brand Colour Palette
Aligned with [docs/ui-spec.md](../ui-spec.md):

| Role | Token | HEX | RGB | Usage |
|---|---|---|---|---|
| **Synko Cobalt** | `accent.solid` | `#3B82F6` | `59, 130, 246` | Upper half of two-tone symbol, mono brand accent |
| **Graphite Canvas** | `bg.canvas` (dark) | `#0A0A0B` | `10, 10, 11` | App icon tile background, dark surfaces |
| **Graphite Ink** | `fg.default` (light) | `#111214` | `17, 18, 20` | Lower half & wordmark on light backgrounds |
| **Cloud Ink** | `fg.default` (dark) | `#EDEDEF` | `237, 237, 239` | Lower half & wordmark on dark backgrounds |

---

## Asset Inventory (`docs/brand/` & `apps/web/public/`)
- **Symbols:** `synko-symbol-color.svg` (light), `synko-symbol-dark.svg` (dark), `synko-symbol-cobalt.svg`, `synko-symbol-black.svg`, `synko-symbol-white.svg`
- **Horizontal Lockups:** `synko-horizontal-color.svg`, `synko-horizontal-dark.svg`, `synko-horizontal-black.svg`, `synko-horizontal-white.svg`
- **Stacked Lockups:** `synko-stacked-color.svg`, `synko-stacked-dark.svg`
- **Wordmarks:** `synko-wordmark-black.svg`, `synko-wordmark-white.svg`
- **App Icon & Web Icons:** `docs/brand/synko-app-icon.svg` and `apps/web/public/{favicon.ico, favicon.svg, favicon-16.png, favicon-32.png, favicon-48.png, apple-touch-icon.png, icon-192.png, icon-512.png, maskable-512.png, site.webmanifest}`
- **React Component:** `apps/web/src/components/icons/SynkoLogo.tsx` (`<SynkoMark size={18} />`)

---

## Clear Space, Minimum Size & Rules
- **Clear space:** Keep at least `0.25×` the symbol height clear on all sides.
- **Minimum size:** Symbol `16px` digital (`6mm` print); Horizontal lockup `96px` wide (`28mm` print).
- **Do not:** Add gradients, drop shadows, neon glows, rotate the mark, stretch/distort the aspect ratio, or recolor the halves outside the approved palette.
