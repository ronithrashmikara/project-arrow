# Project Arrow design system

Source of truth for the visual language used by the React + Vite + Tailwind web app in
`apps/web`.

## 1. Purpose

Project Arrow's design system is the shared visual and interaction language for the React +
Vite + Tailwind web app in `apps/web`. It documents the Midnight Jungle colour tokens,
typography, spacing and reusable components so new screens look and behave consistently. Every
rule here is aimed at WCAG 2.2 AA conformance and a Lighthouse accessibility score of at least
90.

## 2. Colour tokens

The tokens live in the `@theme` block of `apps/web/src/index.css`. Tailwind v4 turns each
`--color-*` variable into utility classes, so use the class names below instead of raw hex
values. All 13 tokens requested are defined in the theme, so none needed "needs check".

| Token name | Hex | Tailwind class name used in the code | Used for |
| --- | --- | --- | --- |
| Midnight Jungle | `#040A05` | `text-midnight` | App base background and text on the primary (emerald) button. |
| Deep Forest | `#031912` | `bg-deep-forest` (`/85`, `/95`) | Sidebar surface, sticky table headers, map and tooltip surfaces. |
| Forest Shadow | `#0C2B25` | `bg-forest-shadow` (`/40`–`/70`), `border-forest-shadow` | Card and input fills, hover rows, dividers and card borders. |
| Atmospheric Teal | `#123C3A` | `border-atmospheric-teal` | Glass-card outlines, input borders and panel separators. |
| Electric Emerald | `#2BE38B` | `bg-electric-emerald`, `text-electric-emerald`, `border-electric-emerald` | Primary action fill, active-nav marker, global focus ring, positive trends. |
| Fresh Emerald | `#3DCF8E` | `bg-fresh-emerald`, `text-fresh-emerald` | Primary-button hover, brand mark and the "Good" leaderboard tier. |
| Luminous Mint | `#6CE9B4` | `text-luminous-mint`, `bg-luminous-mint` | Links, median lines, emphasis text and mint status pills. |
| Soft Sea Glass | `#C4DDD1` | `text-soft-sea-glass` | Body copy, table headers, chart labels and supporting text. |
| Mountain Teal | `#255454` | `border-mountain-teal` | Control borders, secondary-button border and scrollbar thumb. |
| Misty Blue Teal | `#487674` | `text-misty-blue-teal`, `bg-misty-blue-teal`, `border-misty-blue-teal` | Hints, small notes, hover borders, heat-map midpoint and box-plot whiskers. |
| Sunset Gold | `#F1C087` | `text-sunset-gold`, `bg-sunset-gold/10`, `border-sunset-gold/50` | "Needs improvement" tier, outliers, warning text and delete actions. |
| Warm Copper | `#BE8144` | `text-warm-copper`, `bg-warm-copper/10`, `border-warm-copper/60` | Errors, suppressed / locked badges and the box-plot mean marker. |
| White Text (`paper`) | `#F8F9FB` | `text-paper` | Primary text, headings, table values and KPI numbers. |

> The CSS file stores hex values in lowercase; the uppercase values above are the same colours.
> Use the Tailwind token name (`paper`, `deep-forest`, ...) rather than copying hex codes into
> components.

## 3. Contrast notes

Ratios use the WCAG 2.x relative-luminance formula
`(lighter luminance + 0.05) / (darker luminance + 0.05)`, rounded to two decimals. Normal text
needs **4.5:1**; large text (24px+, or 18.66px+ bold) and UI boundaries need **3:1**.

| Text / border | Background | Approx. contrast | AA normal text (4.5:1) | AA large text / UI (3:1) | Guidance |
| --- | --- | --- | --- | --- | --- |
| White Text (`paper`) | Deep Forest | **17.31:1** | Pass | Pass | Safe for body text, headings and KPI values. |
| Soft Sea Glass | Deep Forest | **12.69:1** | Pass | Pass | Safe for supporting text and table headers. |
| Misty Blue Teal | Deep Forest | **3.58:1** | Fail | Pass | Only for decorative marks or large text. Do **not** use for 11–12px hints. |
| Mountain Teal border | Deep Forest | **2.15:1** | Fail | Fail | Too weak for input borders. Use Misty Blue Teal (3.58:1) or brighter. |
| Midnight Jungle | Electric Emerald | **11.86:1** | Pass | Pass | Primary button text is safe. |
| Atmospheric Teal border | Deep Forest | **1.50:1** | Fail | Fail | Currently used by the year select and pathway inputs; too weak for input borders. |
| Misty Blue Teal | Midnight Jungle | **3.92:1** | Fail | Pass | Same rule as above: decorative or large text only. |

Additional pairs verified in the same pass:

| Text | Background | Contrast | Result |
| --- | --- | --- | --- |
| Electric Emerald | Deep Forest | **10.82:1** | Pass for all text |
| Sunset Gold | Deep Forest | **10.97:1** | Pass for all text |
| Warm Copper | Deep Forest | **5.57:1** | Pass for normal text |
| Soft Sea Glass | Atmospheric Teal | **8.43:1** | Pass for all text |

## 4. Typography and spacing

The app uses a system font stack: `system-ui`, `"Segoe UI"`, `Roboto`, `sans-serif`
(`apps/web/src/index.css`). Numbers use tabular figures globally through
`font-feature-settings: 'tnum' 1`, and components add the `tabular-nums` class.

| Element | Code already used | Notes |
| --- | --- | --- |
| Page title | `text-[22px] leading-7 font-semibold text-paper` | One `<h1>` per page, inside `PageHeader`. |
| Panel title | `text-sm font-semibold text-paper` | 14px. `Panel` renders it as `<h2>`. |
| Label | `text-xs font-medium` | 12px. Used by `YearSelect` and metric labels. |
| Footnote / hint | `text-[11px] leading-4` | 11px. Used by `Footnote`, KPI hints and table notes. |
| Page subtitle | `text-[13px] leading-[18px]` | 13px muted text under the page title. |
| Numbers | `tabular-nums` | Keeps KPI values, table figures and chart numbers aligned. |
| Card corners | `--radius-card: 16px`, `.glass-card` | Frosted card surface. |
| KPI corner token | `--radius-kpi: 14px` | Defined in the theme but not currently referenced by a utility class. |
| Control corners | `rounded-[10px]` | Buttons, inputs, select, error and empty states. |
| Badge corners | `rounded-pill` (`--radius-pill: 999px`) | `Pill`, `LockBadge` and the read-only header chip. |
| Touch target | `h-11` = **44px** | `Button`, `YearSelect` and the export format toggle. |
| Page rhythm | `space-y-6`, `gap-4`, panel padding `px-5 py-4/5` | Vertical spacing between page sections and cards. |

## 5. Components

All shared UI primitives except `PageHeader` are re-exported from
`apps/web/src/components/ui/index.ts`. `PageHeader` lives one level up in
`apps/web/src/components/PageHeader.tsx`. Feature-specific components are
documented at the end of this section and exported from their feature folder.

### GlassCard

- **File:** `apps/web/src/components/ui/GlassCard.tsx`
- **Purpose:** Frosted glass surface (`.glass-card`) used for cards and panels.
- **Props:** `children`, `className?`, `as?` (`'section' | 'div' | 'article'`, default
  `'section'`).
- **Accessibility:** Renders a semantic `<section>` by default. It adds no ARIA itself, so the
  caller must provide a meaningful heading where needed.

### Panel

- **File:** `apps/web/src/components/ui/Panel.tsx`
- **Purpose:** Titled card with an optional description and action area.
- **Props:** `title` (string), `description?`, `actions?`, `children`, `className?`,
  `bodyClassName?`.
- **Accessibility:** Renders the title as an `<h2>`, giving the card a real heading. The
  description is visible text. The actions container has no landmark or `aria-label`.

### KpiCard

- **File:** `apps/web/src/components/ui/KpiCard.tsx`
- **Purpose:** Single headline metric with an optional unit, delta, hint and badge.
- **Props:** `label`, `value`, `unit?`, `delta?`, `deltaLabel?`, `deltaColor?`, `hairline?`,
  `hint?`, `badge?`.
- **Accessibility:** The decorative top hairline is `aria-hidden="true"`. Label, value and delta
  are visible text, and numbers use `tabular-nums`. The optional `deltaLabel` renders as an
  `sr-only` span before the delta so a page can supply words such as "Increase" or "Decrease".
  The optional hint uses Soft Sea Glass, which meets normal-text contrast. The optional `badge`
  renders in a bottom row for a `TrustLabel` or similar status element supplied by the page.

### Button

- **File:** `apps/web/src/components/ui/Button.tsx`
- **Purpose:** Shared primary / secondary / ghost action button.
- **Props:** `variant?` (`'primary' | 'secondary' | 'ghost'`, default `'secondary'`), `icon?`,
  plus all native `<button>` attributes (`onClick`, `disabled`, `aria-*`, ...).
- **Accessibility:** Renders a native `<button type="button">`, so keyboard activation and
  `disabled` work without extra code. The optional icon is wrapped in
  `aria-hidden="true"`. Disabled buttons use `opacity-50` and `cursor-not-allowed`, and hover
  colours use `enabled:hover:` so they do not change while disabled. Focus comes from the
  global `:focus-visible` rule in `index.css`.

### Input

- **File:** `apps/web/src/components/ui/Input.tsx`
- **Purpose:** Labelled text input with optional hint and error messaging.
- **Props:** `label` (required string), `id` (required string), `hint?`, `error?`, `className?`,
  plus all native `<input>` attributes via `InputHTMLAttributes<HTMLInputElement>`.
- **Accessibility:** Renders a visible `<label htmlFor={id}>` above the input and an `h-11`
  (44px) control. When present, the hint and error are linked with `aria-describedby`
  (`<id>-hint` and `<id>-error`). An error also adds `aria-invalid="true"`, a
  `border-warm-copper` border, and a `role="alert"` message, so colour is not the only signal.
  Disabled inputs use `opacity-50` and `cursor-not-allowed`. The component does not override
  the global focus ring.

### Pill

- **File:** `apps/web/src/components/ui/Pill.tsx`
- **Purpose:** Rounded status / tag chip.
- **Props:** `children`, `tone?` (`'mint' | 'copper' | 'gold'`, default `'mint'`), `icon?`.
- **Accessibility:** Renders a `<span>`, so it is not focusable. The icon is `aria-hidden`. Tone
  changes colour but the visible text always carries the meaning.

### TrustLabel

- **File:** `apps/web/src/components/ui/TrustLabel.tsx`
- **Purpose:** Shows the data-quality level of a figure using the shared `Pill` style.
- **Props:** `level` (`'verified' | 'evidence_backed' | 'self_declared' | 'estimated'`).
- **Levels:** `verified` — "Verified" with ✓ (mint); `evidence_backed` — "Evidence-backed" with
  ◆ (mint); `self_declared` — "Self-declared" with ✎ (gold); `estimated` — "Estimated" with ≈
  (copper). Wording, icon and tone live in one `TRUST_LABELS` map.
- **Accessibility:** Visible text plus an `aria-hidden` icon, so meaning never relies on colour
  alone. An `sr-only` "Data trust level: " prefix makes the label's purpose clear to screen
  readers. `TRUST_DESCRIPTIONS` provides one plain sentence per level for footnotes.

### LockBadge

- **File:** `apps/web/src/components/ui/LockBadge.tsx`
- **Purpose:** Marks a suppressed `k < 5` value.
- **Props:** `label?` (default `'Suppressed (k < 5)'`).
- **Accessibility:** Shows the text label next to the lock, so colour is not the only signal.
  The 🔒 emoji is `aria-hidden="true"`.

### Spinner

- **File:** `apps/web/src/components/ui/Spinner.tsx`
- **Purpose:** Loading message with an animated ring.
- **Props:** `label?` (default `'Loading'`).
- **Accessibility:** The wrapping `<p>` has `role="status"` and `aria-live="polite"`, and the
  label is visible text (rendered as `Loading…`).

### ErrorBox

- **File:** `apps/web/src/components/ui/ErrorBox.tsx`
- **Purpose:** Inline error message for failed data requests.
- **Props:** `message`.
- **Accessibility:** Uses `role="alert"` so screen readers announce it. The visible text starts
  with "Could not load data." followed by the message.

### EmptyState

- **File:** `apps/web/src/components/ui/EmptyState.tsx`
- **Purpose:** Hatched surface shown when a list or chart has no data.
- **Props:** `message`.
- **Accessibility:** The message is visible text. It has no `role` or live region, so it relies
  on the surrounding panel for context.

### YearSelect

- **File:** `apps/web/src/components/ui/YearSelect.tsx`
- **Purpose:** Reporting-year filter used in page headers.
- **Props:** `value`, `years` (string array), `onChange`.
- **Accessibility:** A native `<select>` with a visible `<label htmlFor="reporting-year">` and an
  `h-11` (44px) control. The id is hard-coded, so only one instance per page is safe.

### Footnote

- **File:** `apps/web/src/components/ui/Footnote.tsx`
- **Purpose:** Small explanatory note at the bottom of a page.
- **Props:** `children`.
- **Accessibility:** Renders a plain `<p>` with `text-[11px]` and Soft Sea Glass text, which has
  strong contrast on the dark page background.

### PageHeader

- **File:** `apps/web/src/components/PageHeader.tsx`
- **Purpose:** Page title block with subtitle and optional header actions.
- **Props:** `title` (ReactNode), `subtitle?`, `actions?`.
- **Accessibility:** Renders a `<header>` with one `<h1>` for the page title, a `<p>` subtitle
  and a wrapper for actions.

### HotelConsentSettings

- **File:** `apps/web/src/features/consent/HotelConsentSettings.tsx`
- **Export:** `apps/web/src/features/consent/index.ts`
- **Purpose:** Owner-facing consent panel for granting or withdrawing data-sharing permissions,
  with an append-only recent-activity list.
- **Props:** `repository?` (`ConsentRepository`, defaults to `consentRepo` from
  `apps/web/src/features/consent/consentRepository.ts`).
- **Accessibility:** Uses a `Panel` with an `<h2>` title and visible status text in `Pill`s, so
  state is never conveyed by colour alone. All actions use the shared `Button` (`h-11`, 44px) and
  are disabled while saving. Withdrawal uses an inline confirmation with visible text and no
  `window.confirm`. A visually hidden `aria-live="polite"` region announces the result of each
  change, and the recent activity list uses `<time>` for dates. The component does not override
  the global focus ring.

### ConsentLedger

- **File:** `apps/web/src/features/consent/ConsentLedger.tsx`
- **Export:** `apps/web/src/features/consent/index.ts`
- **Purpose:** Read-only, newest-first table of consent grants and withdrawals.
- **Props:** `repository?` (`ConsentRepository`, defaults to `consentRepo`).
- **Accessibility:** The table has an `sr-only` caption, `scope="col"` headers and a
  `scope="row"` date header, and sits in a horizontal scroll wrapper. Each date uses a `<time>`
  element with the machine-readable value in `dateTime`. The action is always visible text in a
  `Pill`; mint/copper tone is supplementary, so status never relies on colour alone.

### GroupStatsTable

- **File:** `apps/web/src/features/policy/GroupStatsTable.tsx`
- **Purpose:** Reusable emissions table for one grouping (segment or size band).
- **Props:** `caption`, `labelHeader`, `rows` (`{ label: string; stat: GroupStat }[]`).
- **Accessibility:** Uses an `sr-only` caption, `scope="col"` headers and a `scope="row"` label
  header inside a horizontal scroll wrapper. Suppressed rows show a `LockBadge` and dashes with
  no numbers. The decorative relative bar is `aria-hidden="true"`, and every value is also
  visible as text.

### TrendChart

- **File:** `apps/web/src/features/policy/charts/TrendChart.tsx`
- **Purpose:** Recharts line chart of national kg CO₂e per guest night over time.
- **Props:** `points` (`TrendPoint[]`), `height?` (default `300`).
- **Accessibility:** The chart wrapper has `role="img"` and a range-based `aria-label`, and a
  visually hidden table repeats the published points (period, intensity, guest nights) for screen
  readers. Suppressed points are skipped, with a visible `Footnote` giving the count.

### HeatMap

- **File:** `apps/web/src/features/policy/charts/HeatMap.tsx`
- **Purpose:** Inline SVG choropleth of Sri Lanka districts for policy metrics.
- **Props:** `districts` (`DistrictHeatStat[]`), `metric?` (`'median_intensity' | 'total_kg' | 'kg_per_guest_night'`, default `'median_intensity'`).
- **Accessibility:** The SVG is a `role="group"` with an accessible name; district shapes are in a `role="list"` and each is a `role="listitem"` with a tab stop. Focus uses a visible high-contrast stroke (no `outline: none`). Accessible names come from `districtLabel.ts` (published vs suppressed wording). The tooltip appears on hover and on focus, hides on blur and on Escape, and mirrors the accessible text. Suppressed districts show a hatch fill plus a decorative lock (`aria-hidden`) and are described by text only. The overview page links to the district breakdown table as a text alternative.

## 6. Accessibility rules

- **Touch targets:** interactive controls should be at least **44 × 44 px** (`h-11`). Add
  padding rather than shrinking icon buttons.
- **Visible keyboard focus:** keep the global `:focus-visible` outline (2px Electric Emerald,
  2px offset). Never remove it with `outline: none` unless a stronger replacement is added.
- **Never use colour alone:** pair colour with text or an icon — for example the ↑/↓ delta
  arrows, the "Suppressed (k < 5)" label and the leaderboard tier text.
- Trust labels: data-quality state is always shown as text plus icon, never colour alone.
- **Label every input:** use a visible `<label htmlFor>` where possible, or an `sr-only` label
  when the design has no room. Placeholders are not labels.
- **Hide decorative icons:** wrap emoji and glyph icons in `aria-hidden="true"` when the
  adjacent text already explains them.
- **Tables:** every table needs a `<caption>` (visible or `sr-only`) and `scope="col"` /
  `scope="row"` on header cells.
- **Charts:** give each chart `role="img"` and an `aria-label`, or provide the same data in a
  table or text summary.
- Charts: every chart has role=img with an aria-label and a visually hidden data table.
- **Contrast:** 4.5:1 for normal text, 3:1 for large text and UI boundaries. Do not use Misty
  Blue Teal for small text.

## 7. Known gaps

These findings include some items already fixed inline; the rest remain open.

1. **Touch targets below 44px**
   - Sidebar navigation links use `h-10` (40px) in `apps/web/src/App.tsx`.
   - The header help button is `h-8 w-8` (32px) in `apps/web/src/App.tsx`.
   - In `apps/web/src/features/policy/PathwayPage.tsx`, the scenario Save button
     (`px-3 py-1 text-xs`) and the Load / Rename / Delete / edit Save / Cancel buttons
     (`px-2 py-1 text-[10px]`) are well under 44px tall.

2. **Raw inputs in PathwayPage miss the shared control sizing**
   - The scenario name inputs use `px-2 py-1` with no `h-11` / `min-h-11`
     (`apps/web/src/features/policy/PathwayPage.tsx`).
   - The three range sliders are `h-2` (8px), so the clickable track is much smaller than the
     44px minimum touch target.

3. **Map focus is invisible**
   - Fixed for `HeatMap.tsx`: district paths are focusable inside a `role="group"`/`role="list"`
     structure, `outline: none` is removed, and a visible high-contrast focus stroke is applied
     (tooltip also appears on focus). (`Button` and raw PathwayPage inputs are not the source of
     this gap.)

4. **Low-contrast small text**
   - `text-misty-blue-teal` is used at 11–12px in several places, but it is only **3.58:1** on
     Deep Forest and **2.97:1** on Forest Shadow, below the 4.5:1 normal-text minimum.
   - Remaining examples: the sidebar note in `App.tsx`, the pathway help box and scenario
     metadata, the category summary note, the export API note, the report metadata and chart
     `n =` labels.
   - The `KpiCard` hint has been changed to Soft Sea Glass, so it is no longer part of this
     gap.

5. **Weak borders on real controls**
   - `border-mountain-teal` is **2.15:1** on Deep Forest, below the 3:1 UI minimum. It is used
     on secondary buttons and header controls.
   - `border-atmospheric-teal` is **1.50:1** on Deep Forest and is the actual border used by
     `YearSelect` and the PathwayPage inputs, so those input boundaries are also too weak.

6. **Interactive controls nested inside links**
   - `apps/web/src/features/policy/ExportPage.tsx` and
     `apps/web/src/features/policy/DistrictPage.tsx` wrap a `<Button>` inside an `<a>` for CSV
     downloads. This nests two interactive elements, which is invalid interactive content and
     can produce confusing focus and activation behaviour.

7. **Charts without accessible names**
   - Fixed for `apps/web/src/features/policy/charts/TrendChart.tsx` only, which now has
     `role="img"`, an `aria-label` and a visually hidden data table.
   - `apps/web/src/features/policy/charts/SeasonalityChart.tsx` (Recharts) still has no
     `role="img"`, `aria-label` or text alternative for the series.
   - The Recharts bar chart in `PathwayPage.tsx` is also still missing an accessible
     name/description.
   - `BoxPlot` does provide `role="img"` and an `aria-label`; `HeatMap` uses `role="group"` with a
     `role="list"` of districts instead.

8. **Ambiguous map semantics**
   - Fixed for `HeatMap.tsx`: the SVG uses `role="group"` with an accessible name, districts are
     wrapped in a `role="list"`, and each focusable district is a `role="listitem"`.

9. **EmptyState is not announced**
   - `EmptyState` has no `role="status"` or `aria-live`, so a panel that changes from data to an
     empty message is not announced to screen-reader users.

10. **YearSelect uses a fixed id**
    - `YearSelect` hard-codes `id="reporting-year"`. Rendering two instances on one page would
      create duplicate ids and break the label association.
