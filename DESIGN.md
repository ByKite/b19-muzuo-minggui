---
name: 沐野家具 · 木作明规（MUYE SSOT & Fit Check）
colors:
  background: "#F3F0E8"
  surface: "#FFFDF7"
  surface-container: "#E8E3D8"
  primary: "#1F2A22"
  on-primary: "#FFFDF7"
  on-background: "#1F211C"
  on-surface: "#1F211C"
  secondary: "#7C5D43"
  outline: "#D5CFC2"
  error: "#B8352B"
  warning: "#9A5B13"
  success: "#23533A"
---

# Design System: 沐野家具 · 木作明规（Aligned to muyejiaju.cn）

> Extracted directly from the live rendered styles and `:root` custom properties of `https://www.muyejiaju.cn/` and `https://www.muyejiaju.cn/products/` (local headless Chromium inspection).

## 1. Visual Theme & Atmosphere

The visual language mirrors MUYE (`muyejiaju.cn`): a quiet, sunlit eastern timber gallery grounded in natural unbleached raw paper (`#F3F0E8`), warm rice-paper cards (`#FFFDF7`), deep pine-forest ink (`#1F2A22`), and subtle walnut joinery linework (`#7C5D43`). Sections breathe through generous open margins and `1px` architectural hairline dividers (`rgba(31, 33, 28, 0.14)`), avoiding heavy drop shadows or busy dashboard chrome.

To keep both desktop and mobile phone interactions effortless, the workspace separates primary tasks into three top-level tabs (`商品展厅` | `入户测算` | `四地对账`) while keeping the locked Single Source of Truth (`单源主档`) docked on the left on desktop and neatly collapsible on mobile.

## 2. Color Palette & Roles

### Primary Foundation
- **Raw Linen Paper (`--paper`: `#F3F0E8`)** — Root page background and sticky header canvas (`rgba(243, 240, 232, 0.92)` with backdrop blur).
- **Warm Rice Paper (`--white`: `#FFFDF7`)** — Primary showroom stage, CAD drawing sheets, and active control surfaces.
- **Deep Paper Stone (`--paper-deep`: `#E8E3D8`)** — Architectural Master Record sidebar, table headers, and muted segmented tracks.
- **Order Hairline (`--line`: `#D5CFC2` / `rgba(31, 33, 28, 0.14)`)** — `1px` structural grid dividers across tables, drawers, and 4-market columns.

### Accent & Interactive
- **Deep Pine Forest (`--forest`: `#1F2A22`)** — Primary call-to-action buttons, active tab indicators, and brand buttons (`#FFFDF7` label text).
- **Walnut Timber (`--wood`: `#7C5D43`)** — Material series index (`净 / 然 / 野`), single-source drafting leader lines, and architectural dimension callouts.

### Typography & Text Hierarchy
- **Charcoal Pine Ink (`--ink`: `#1F211C`)** — Display titles, product names, prices, and primary table data (`> 11.9:1` WCAG AAA contrast on `#F3F0E8`).
- **Moss Stone Muted (`--muted`: `#5C5E55`)** — Field labels, supporting notes, and secondary navigation (`>= 5.2:1` WCAG AA contrast on `#F3F0E8` and `#E8E3D8`).

### Functional States
- **Botanical Pass (`#23533A`)** — Verified compliance dots and positive geometric clearance (`+34.9 cm`).
- **Wood-Wax Amber (`#9A5B13`)** — Unverified regional shipping zone inquiry and measurement uncertainty review alerts.
- **Cinnabar Seal Red (`#B8352B`)** — Material/dimension/carton-image tamper block borders and Sutherland-Hodgman wall-collision polygons.

## 3. Typography Rules

### Hierarchy & Weights
- **Editorial Serif (`--serif`: `"Songti SC", "Noto Serif SC", "STSong", "SimSun", Georgia, serif`)** — Used for the `沐野` brand masthead, product `H1` titles (`24px–30px`, weight `500–600`, tight tracking `-0.025em`), material series characters (`净 / 然 / 野`), and primary section headings.
- **Humanist Sans with Tabular Numerals (`--sans`: `-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", "Noto Sans Thai", sans-serif`)** — Used for body copy (`14px–15px`, line-height `1.6`), multilingual product specs, CAD measurements, and interactive controls (`font-variant-numeric: tabular-nums` throughout).

### Spacing Principles
- UI labels stay `>= 13px` above the fold; mobile form inputs and `<select>` controls enforce `16px` on `<640px` viewports to prevent iOS Safari auto-zoom.

## 4. Component Stylings

### Navigation & Top-Level Tabs
- Sticky top bar (`#F3F0E8` translucent blur) featuring the `沐野 MUYE` editorial masthead, three dedicated top-level view tabs (`商品展厅` | `入户测算` | `四地对账`) so `Room & Lift Fit Check` has its own spacious, mobile-friendly workspace rather than being stacked below the product page, inline 4-market selector, and `#1F2A22` forest trigger for Red-Team testing.

### Buttons
- Primary actions use solid Deep Pine Forest (`#1F2A22`) with `#FFFDF7` text and crisp architectural corners (or MUYE's header action pill), paired with subtle `:active` press scaling (`scale(0.985)`, `150ms cubic-bezier(0.23, 1, 0.32, 1)`).

### Domain-Specific Components
- **Showroom Stage**: Clean two-column gallery pairing natural-light timber photography and MUYE's `净 / 然 / 野` material expression grid with the consumer buy box and 1-tap jump into `入户测算`.
- **Standalone Room & Lift Fit Check Tab**: Dedicated full-width interactive CAD stage for L-corridor turning envelopes, HDB elevator dual-elevation cross-sections, continuous angle/width sliders, and 1-tap floor A4/card homography photo calibration.

## 5. Layout Principles

- **Max Content Shell**: `1320px` showroom/tool container paired with a `276px` left Master Record title-block sidebar on `>=1024px`.
- **Mobile Touch Adaptation (`360px–430px`)**: Zero horizontal overflow (`0px`), sticky 3-tab thumb bar (`44px` touch height) allowing instant switching between `商品展厅`, `入户测算`, and `四地对账`, collapsible 1-line Master Record strip, and full-screen `100dvh` touch ROI photo calibrator.
