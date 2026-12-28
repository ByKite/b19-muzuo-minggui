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

> Extracted from the live rendered styles and `:root` custom properties of `https://www.muyejiaju.cn/` and `https://www.muyejiaju.cn/products/`, unified with concentric border-radius tokens (`shadcn/ui` · Linear · Apple HIG) and strict 4-tier visual hierarchy.

## 1. Visual Theme & Atmosphere

The visual language mirrors MUYE (`muyejiaju.cn`): a quiet, sunlit eastern timber gallery grounded in natural unbleached raw paper (`#F3F0E8`), warm rice-paper surfaces (`#FFFDF7`), deep pine-forest ink (`#1F2A22`), and walnut joinery linework (`#7C5D43`). Sections breathe through crisp `1px` structural borders (`#D6D0C3`) and soft concentric corners rather than heavy drop shadows or mismatched pill/sharp-box chrome.

Workspace navigation separates tasks into three top-level tabs (`商品展厅` | `入户测算` | `四地对账`). Entering `入户测算` hides the redundant Master Record sidebar and market switcher so buyers and mobile reviewers get an unobstructed, multi-product spatial fit workspace.

## 2. Color Palette & Roles

### Primary Foundation
- **Raw Linen Paper (`--paper`: `#F3F0E8`)** — Root page background and translucent sticky header (`rgba(243, 240, 232, 0.94)`).
- **Warm Rice Paper (`--white`: `#FFFDF7`)** — Primary showroom stage, CAD drawing cards, active segmented items, and modal dialogs.
- **Deep Paper Stone (`--paper-deep`: `#E8E3D8`)** — Master Record sidebar, segmented tracks, and muted table headers.
- **Order Hairline (`--line`: `#D5CFC2`)** — `1px` card outlines, dividers, and table hairlines.

### Accent & Functional States
- **Deep Pine Forest (`--forest`: `#1F2A22`)** — Reserved strictly for the single Primary CTA per screen (`#FFFDF7` text) and active top-level tab indicator.
- **Walnut Timber (`--wood`: `#7C5D43`)** — Material series accents (`净 / 然 / 野`), architectural dimension ticks, and wood-craft callouts.
- **Charcoal Pine Ink (`--ink`: `#1F211C`)** — Headings, prices, and numeric readouts (`> 11.9:1` WCAG AAA contrast on `#F3F0E8`).
- **Moss Stone Muted (`--muted`: `#5C5E55`)** — Supporting labels and secondary descriptions (`>= 5.2:1` WCAG AA contrast).
- **Botanical Pass (`#23533A`)** / **Wood-Wax Amber (`#9A5B13`)** / **Cinnabar Seal Red (`#B8352B`)** — Semantic badges, compliance locks, and CAD collision polygons.

## 3. Concentric Border-Radius System & 4-Tier Visual Hierarchy

### Concentric Radius Scale (`R_inner = R_outer - padding`)
Eliminates jarring clashes between `9999px` pill buttons and `0px` sharp rectangles:
- `--radius-xs: 4px` — Micro swatches & progress tracks
- `--radius-sm: 6px` — Semantic `Badge` chips, active items inside `SegmentedControl` (`10px - 4px`)
- `--radius-md: 8px` — All `Button` variants, `.ui-select` dropdowns, text/number inputs, popover menu rows
- `--radius-lg: 10px` — `SegmentedControl` outer track, framed data tables, toast notifications
- `--radius-card: 12px` — Product cards, CAD canvas shell, decision panels, 4-market comparison frame, popovers
- `--radius-modal: 16px` — Full-screen/centered dialogs (e.g. `PhotoCalibratorModal`)

### Strict 4-Tier Action Hierarchy (`src/client/components/ui/button.tsx`)
Implemented with `class-variance-authority` (`joe-bell/cva`) and Radix primitives (`@radix-ui/react-toggle-group`, `@radix-ui/react-dialog`, `@radix-ui/react-popover`):
1. **`primary`** (`#1F2A22` fill) — **Max 1 per screen**: Showroom buy action or Fit Check final route decision CTA.
2. **`secondary`** (`#FFFDF7` surface + `#CFC8B9` border) — High-frequency utility controls: header `红队测试` (when idle), Fit Check `拍照标定测宽`, Showroom `去入户测算`.
3. **`subtle`** (`#F3F0E8` muted surface) — Left sidebar `L3 审校快捷工具` and auxiliary switches.
4. **`ghost`** (borderless link) — Low-frequency secondary actions (`改字测试`, `记入售前入户追问台账`, `自定义规格`).
5. **`danger`** (`#B8352B` fill/tint) — Reserved exclusively for Red-Team active alerts and tamper restoration.

## 4. Domain Components & Constraint Engineering

- **Multi-Product Room & Lift Fit Check (`FitCheckWidget.tsx`)**:
  - **Tier 1 Product Picker**: 4-card selector covering all 3 MUYE SSOT dining tables (`MY-DT-140`, `MY-DT-180`, `MY-DT-240`) with real-time per-building compatibility badges, plus a 4th `自定义家具` card with preset categories (`木作餐边柜 160` / `三人实木框架沙发 220` / `书房长书桌 150`) and arbitrary `L × W × H` inputs + knock-down flat-pack toggle.
  - **Tier 2 True-Scale CAD Canvas**: Top toolbar cleanly separates Left view mode (`楼道拐角` | `电梯门轿厢`) from Right building standard presets (Singapore HDB, Singapore BCA *Code on Accessibility* `90×120×140 cm`, China `GB 50096-2011` stretcher lift `90×110×210 cm`, Old Walk-up, Villa). Swept-path 0°–90° union envelopes and exact wall-overlap polygons are computed via `mfogel/polygon-clipping` and cross-verified against Sutherland-Hodgman half-plane clipping (`< 1e-6 cm²`).
  - **Tier 3 Decision Column**: Separates the quantitative pass/block readout, dedicated `搬运方案对比` (`整桌搬运` vs `拆腿两箱 · 推荐`), single `Primary` action button, and low-weight `Ghost` inquiry log button.
- **Typography & Motion**:
  - Editorial serif (`--serif`) for `H1`/product names/section titles; humanist sans (`--sans`) with `tabular-nums` for CAD numbers and body copy.
  - Tactile `:active` scale (`0.985`, `150ms cubic-bezier(0.23, 1, 0.32, 1)`), guarded by `@media (hover: hover)` and `prefers-reduced-motion: reduce`.
  - Mobile (`360px–430px`): `0px` horizontal overflow, `44px` minimum touch targets, `16px` mobile inputs/selects to avoid iOS zoom, and `pb-16` bottom clearance above the sticky workbench bar.
