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

> Aligned to the rendered palette and `:root` tokens of `https://www.muyejiaju.cn/`, unified with concentric border radii (`shadcn/ui` · Radix UI primitives) and pure-Chinese operational chrome.

## 1. Visual Theme & Navigation Architecture

- **Warm Eastern Timber Gallery**: Unbleached raw linen background (`#F3F0E8`), rice-paper working cards (`#FFFDF7`), deep pine-forest ink (`#1F2A22`) strictly reserved for the single primary action per viewport, and walnut joinery accents (`#7C5D43`).
- **Top-Level Workspace Order**: Strictly **`商品展厅` | `四地对账` | `入户测算`**, paired with a quiet top-right **`运营工具`** slide-over drawer (`Sheet`). No permanent left sidebar and no permanent bottom sticky bar—every viewport (`1440×820`, `1366×768`, `390×844`) opens cleanly with zero CTA clipping.
- **Language Boundary**: Operational chrome is 100% pure Chinese with zero decorative English suffixes or internal rule codes in default surfaces; inside the Showroom consumer card, each market renders authentic target-language product copy (中国中文 / 新加坡 English / 泰国 ภาษาไทย / 马来西亚 Bahasa Melayu).

## 2. Color & Radius Tokens

- `--paper: #F3F0E8` · `--paper-deep: #E8E3D8` · `--white: #FFFDF7`
- `--forest: #1F2A22` · `--wood: #7C5D43` · `--ink: #1F211C` · `--muted: #5C5E55` · `--line: #D6D0C3`
- `--state-pass: #23533A` · `--state-amber: #9A5B13` · `--state-vermilion: #B8352B`
- Concentric radius scale: `--radius-xs: 4px`, `--radius-sm: 6px`, `--radius-md: 8px`, `--radius-lg: 10px`, `--radius-card: 12px`, `--radius-modal: 16px`.

## 3. Unified Radix UI Primitives & Human-First Controls

- **Zero Native `<select>`, Zero Sliders**: All dropdowns use `@radix-ui/react-select` (MUYE warm-paper portal menu, description subtitles, full keyboard navigation). All clearance inputs use `DimensionField` (`type="text" inputMode="decimal"`, `16px` mobile font, explicit `cm` unit suffix, circled CAD callout badges `①②③`, and `最窄` prefix so buyers measure only the tightest bottleneck once).
- **Six-Scene Route Fit Workbench (`FitCheckWidget.tsx` + `FitSceneCanvas.tsx`)**:
  - Top compact furniture switcher (`「净」140` / `「然」180` / `「野」240` / `自定义家具`) + `上楼方式` (`电梯上楼` / `步梯上楼` / `一层直入`) + `填入常用户型` (non-destructive merge guard when manual inputs exist).
  - 6 independent pure-Chinese Radix tabs: **`门洞与直通道`** | **`电梯门与轿厢`** | **`直角楼道`** | **`丁字走廊`** | **`步梯与平台`** | **`餐厅落位`**.
  - Desktop 3-column workbench (`276px` numeric inputs | true-scale metric CAD canvas | `316px` unified full-route decision column separating overall route verdict from local scene clearance, preventing any contradictory green pass).
  - Exact geometric solvers (`src/shared/engine/routeCheck.ts` + `polygon-clipping`) verified by 174 automated Vitest & property tests.
- **Row-Aligned Four-Market Reconciliation Table (`FourMarketMatrix.tsx`)**: Semantic comparison `<table>` (核对项目 | 主档标准依据 | 中国 | 新加坡 | 泰国 | 马来西亚) with `只看异常` filter and right-side `审校详情` Sheet showing magnified orthographic `SpecSheetPreviewSvg` and one-click restore.
- **Editorial Showroom (`ShowroomView.tsx`)**: Unobstructed oak dining table photography, full multi-line delivery/material commitments (no single-line truncation), on-demand `查看用料与主档依据` Sheet, and inspectable local delivery plan preview.
