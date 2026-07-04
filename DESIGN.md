---
name: Lilka
description: Desktop-class AI development workspace with a restrained warm-lilac product UI.
colors:
  bg: "oklch(0.99 0.002 240)"
  bg-2: "oklch(0.985 0.002 240)"
  bg-3: "oklch(0.97 0.003 240)"
  panel: "#ffffff"
  border: "oklch(0.95 0.002 240)"
  border-strong: "oklch(0.90 0.004 240)"
  divider: "oklch(0.96 0.002 240)"
  fg: "oklch(0.22 0.008 240)"
  fg-2: "oklch(0.35 0.008 240)"
  fg-3: "oklch(0.50 0.006 240)"
  fg-4: "oklch(0.70 0.005 240)"
  accent: "oklch(0.18 0.005 240)"
  accent-2: "oklch(0.35 0.005 240)"
  accent-soft: "oklch(0.96 0.003 240)"
  ok: "oklch(0.62 0.13 150)"
  ok-soft: "oklch(0.95 0.04 150)"
  run: "oklch(0.68 0.14 75)"
  run-soft: "oklch(0.96 0.05 80)"
  err: "oklch(0.58 0.2 25)"
  err-soft: "oklch(0.95 0.04 25)"
  info: "oklch(0.60 0.13 230)"
  info-soft: "oklch(0.95 0.03 230)"
  dark-bg: "oklch(0.12 0.002 240)"
  dark-bg-2: "oklch(0.14 0.002 240)"
  dark-panel: "oklch(0.14 0.002 240)"
  dark-fg: "oklch(0.96 0.002 240)"
  dark-accent: "oklch(0.96 0.002 240)"
typography:
  display:
    fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "0"
  headline:
    fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "0"
  title:
    fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0"
  body:
    fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0"
  label:
    fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.45
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  full: "999px"
spacing:
  xxs: "4px"
  xs: "6px"
  sm: "8px"
  md: "10px"
  lg: "12px"
  xl: "16px"
  xxl: "20px"
  page: "32px"
components:
  button-default:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.fg}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "28px"
    typography: "{typography.label}"
  button-primary:
    backgroundColor: "{colors.fg}"
    textColor: "{colors.bg}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "28px"
    typography: "{typography.label}"
  button-accent:
    backgroundColor: "{colors.accent}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "28px"
    typography: "{typography.label}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.fg}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "28px"
    typography: "{typography.label}"
  chip-default:
    backgroundColor: "{colors.bg-3}"
    textColor: "{colors.fg-2}"
    rounded: "{rounded.full}"
    padding: "0 7px"
    height: "20px"
    typography: "{typography.label}"
  card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.fg}"
    rounded: "{rounded.lg}"
    padding: "16px"
  input:
    backgroundColor: "{colors.bg-2}"
    textColor: "{colors.fg}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "30px"
    typography: "{typography.body}"
---

# Design System: Lilka

## 1. Overview

**Creative North Star: "The Workbench Console"**

Lilka's visual system is a compact product UI for real development work. It should feel like a precise workbench: many tools are available, but the surface stays quiet, legible, and mechanically consistent. The warm-lilac accent gives the product an identity without turning every screen into decoration.

The system is built around restrained neutral layers, small type, bordered panels, compact controls, and explicit state. It rejects generic SaaS decoration, landing-page patterns inside the app, ornamental gradients, default glassmorphism, and "AI toy" aesthetics. A user should trust the interface the way they trust an editor, a terminal, or an issue tracker.

**Key Characteristics:**
- Dense, task-first layouts with sidebars, rails, panels, editors, forms, and lists.
- Warm-lilac OKLCH tokens as the canonical color source.
- Inter for product UI, JetBrains Mono for code, keycaps, IDs, and technical fragments.
- Borders and tonal layering before heavy shadows.
- Accent used for current selection, primary emphasis, focus, and state, not ornament.

## 2. Colors

The palette is a restrained warm-lilac product system: nearly white neutral surfaces, dark plum-tinted ink, one lilac accent, and semantic status tones for workflow state.

### Primary
- **Workbench Lilac** (`oklch(0.58 0.16 300)`): the primary accent for selected items, active route hints, focus rings, accent buttons, and rare high-signal highlights.
- **Deep Workbench Lilac** (`oklch(0.52 0.18 300)`): hover or stronger emphasis for accent actions.
- **Lilac Wash** (`oklch(0.95 0.03 300)`): selected backgrounds, soft active rows, and low-pressure accent surfaces.

### Secondary
- **Operational Green** (`oklch(0.62 0.13 150)`): successful or completed work.
- **Run Amber** (`oklch(0.68 0.14 75)`): running, pending, or actively changing work.
- **Error Vermilion** (`oklch(0.58 0.2 25)`): failures and destructive states.
- **Info Blue** (`oklch(0.60 0.13 230)`): informational status where no action is required.

### Neutral
- **Canvas** (`oklch(0.99 0.003 300)`): main app background.
- **Layer Low** (`oklch(0.975 0.004 300)`): secondary sidebars, fields, subtle controls.
- **Layer Raised** (`oklch(0.96 0.005 300)`): hover fills, chips, soft containers.
- **Panel White** (`#ffffff`): cards, menus, dialogs, and content panels.
- **Ink** (`oklch(0.22 0.01 300)`): primary text and primary neutral buttons.
- **Ink Muted** (`oklch(0.40 0.01 300)`): secondary readable text.
- **Ink Quiet** (`oklch(0.55 0.01 300)`): metadata, helper text, low-priority labels.
- **Ink Faint** (`oklch(0.70 0.008 300)`): disabled or de-emphasized details.
- **Line** (`oklch(0.92 0.005 300)`): standard borders.
- **Line Strong** (`oklch(0.86 0.008 300)`): stronger boundaries and scrollbar thumbs.
- **Divider** (`oklch(0.94 0.004 300)`): section dividers.

### Dark Mode
- **Dark Canvas** (`oklch(0.17 0.008 300)`): main background when a dark appearance theme is active.
- **Dark Layer Low** (`oklch(0.20 0.009 300)`): sidebar and secondary panel base.
- **Dark Panel** (`oklch(0.21 0.009 300)`): cards, menus, and content panels.
- **Dark Ink** (`oklch(0.97 0.005 300)`): primary text.
- **Dark Workbench Lilac** (`oklch(0.75 0.16 300)`): active selection, focus, and high-signal actions in dark mode.

### Named Rules
**The Accent Rarity Rule.** Use Workbench Lilac for action, selection, and focus only. If more than roughly 10 percent of a screen is accent-colored, the surface is probably losing product clarity.

**The Status Is State Rule.** Green, amber, red, and blue are reserved for status meaning. Do not use them as decorative palette variety.

**The Theme Contract Rule.** Appearance themes can change the active surface colors, but components still consume the same semantic `--lk-*` roles. Do not hard-code Tailwind color classes inside Lilka product components.

## 3. Typography

**Display Font:** Inter with system sans fallbacks
**Body Font:** Inter with system sans fallbacks
**Label/Mono Font:** JetBrains Mono with system monospace fallbacks

**Character:** Typography is compact and utilitarian. Lilka uses one product sans for headings, labels, buttons, data, and body text, with weight and density doing the hierarchy work. Mono is reserved for technical content, IDs, keyboard hints, code, terminal output, and file-like fragments.

### Hierarchy
- **Display** (700, 16px, 1.25): rare app-level headings and prominent empty states. Product screens should avoid hero-scale type.
- **Headline** (600, 14px, 1.35): pane titles, major form sections, drawer headers, and modal titles.
- **Title** (600, 13px, 1.4): card headers, row names, active entity names, and compact section labels.
- **Body** (400, 13px, 1.5): default reading text and form content. Prose should stay around 65 to 75 characters per line; dense tables and file lists can be wider.
- **Metadata** (400 to 500, 11px to 12px, 1.4): timestamps, descriptions, secondary labels, and inline hints.
- **Label** (600 to 700, 9.5px to 12px, 1.4): compact control labels, badges, type tags, and button text.
- **Mono** (500, 10.5px to 12px, 1.45): keycaps, code, terminal snippets, IDs, and values where alignment matters.

### Named Rules
**The Product Scale Rule.** Keep type fixed and compact. Do not use fluid hero clamps inside app surfaces.

**The Label Clarity Rule.** Uppercase is allowed only for short type tags and badges such as entity kinds. Do not use uppercase as body copy or section decoration.

## 4. Elevation

Lilka uses a hybrid of tonal layering, 1px borders, and small shadows. Surfaces are mostly flat at rest; shadows create separation for cards, popovers, the app-mode rail, hover affordances, and raised panels. Shadow should not substitute for layout structure.

### Shadow Vocabulary
- **Hairline Rest** (`0 1px 0 oklch(0.9 0.005 300 / 0.6)`): default button and card rest state.
- **Bounded Low** (`0 1px 2px oklch(0.3 0.02 300 / 0.06), 0 0 0 1px oklch(0.9 0.005 300)`): small raised controls or surfaces that need a crisp edge.
- **Panel Lift** (`0 4px 14px oklch(0.3 0.02 300 / 0.08), 0 1px 3px oklch(0.3 0.02 300 / 0.04)`): hoverable nodes, elevated content, and cards that need separation.
- **Popover Lift** (`0 12px 32px oklch(0.2 0.02 300 / 0.12), 0 2px 6px oklch(0.2 0.02 300 / 0.06)`): menus, dialogs, pickers, and floating overlays.
- **Dock Lift** (`0 16px 42px rgba(0,0,0,.24)`): the floating app-mode rail only.

### Named Rules
**The Border First Rule.** Use borders and tonal layers before large shadows. A border plus a wide soft shadow should be rare and justified by overlay behavior.

**The Overlay Exception Rule.** Blur and glass-like treatment are acceptable for the app-mode dock because it is a floating navigation affordance. Do not spread that treatment to ordinary cards.

## 5. Components

### Buttons
- **Shape:** compact rectangles with `6px` radius. Icon-only buttons keep fixed square dimensions.
- **Primary:** neutral primary uses Ink background with Canvas text, `28px` height, `0 10px` padding, 12.5px text, and a 1px Ink border.
- **Accent:** Workbench Lilac background with white text and Deep Workbench Lilac border. Use for high-signal creation or confirmation actions, not every positive button.
- **Default:** Panel White background, Ink text, 1px Line border, Hairline Rest shadow.
- **Ghost:** transparent background, no border, no shadow. Hover fills with Layer Raised.
- **Hover / Focus:** 120ms background and border transitions. Focus uses a `2px` Workbench Lilac ring via `--lk-accent-ring`; active state moves by `0.5px`.
- **Small:** `24px` height, `0 8px` padding, 11.5px text.

### Chips
- **Style:** `20px` height, `999px` radius, `0 7px` padding, 11px text, 1px Line border for default chips.
- **Status:** success, running, error, and info chips use soft backgrounds with the matching semantic foreground. Running dots pulse to show live activity.
- **Use:** filters, compact state labels, type hints, and inline metadata. Do not use chips as decorative badges.

### Cards / Containers
- **Corner Style:** `12px` for standard cards, `16px` for larger shell-level surfaces, `8px` for rows and avatars.
- **Background:** Panel White for content cards, Canvas or Layer Low for page and sidebar backgrounds.
- **Shadow Strategy:** Hairline Rest at rest. Panel Lift only when a node or surface is interactive or visually floating.
- **Border:** 1px Line by default; Divider separates card headers from content.
- **Internal Padding:** `16px` content padding, `12px 16px` headers, `8px to 10px` for dense rows.

### Inputs / Fields
- **Style:** `30px` height, Layer Low background, 1px Line border, `6px` radius, `0 10px` padding, 12.5px body text.
- **Focus:** use the global focus-visible ring and preserve outline clarity. A focused input should be visibly keyboard-reachable.
- **Error / Disabled:** errors use Error Vermilion plus a readable message. Disabled states should reduce contrast without dropping below legibility.
- **Text Areas:** inherit the same color, border, and radius language, with height set by content needs.

### Navigation
- **App Mode Rail:** persistent left rail with 38px icon buttons, `12px` item radius, and Workbench Lilac active state. It is the always-visible global map and supports keyboard navigation.
- **Sidebars:** dense vertical lists with `8px` row radius, 8px to 10px padding, selected rows using Lilac Wash and a 1px accent border.
- **Command Palette:** search-first product navigation. It should reuse icon, label, row, focus, and panel vocabulary rather than inventing a new style.

### Entity Rows
Entity rows combine a boxed avatar, name, optional uppercase type tag, and muted metadata. The active row uses Lilac Wash background, Workbench Lilac text, and an accent border. Rows should truncate long names and preserve the avatar/label rhythm across agents, agencies, projects, conversations, and marketplace entries.

### Toasts
Toasts are fixed bottom-right alerts with strong semantic backgrounds, white text, a border, and a short opacity/translate transition. They are functional alerts, not decorative banners; copy should say what happened and what to do next when action is needed.

## 6. Do's and Don'ts

### Do:
- **Do** use Canvas, Layer Low, Layer Raised, Panel White, Line, and Ink as the default surface vocabulary.
- **Do** reserve Workbench Lilac for active selection, focus, primary emphasis, and rare high-signal actions.
- **Do** keep app surfaces compact: 13px body type, 28px buttons, 30px fields, 8px rows, and 12px cards are the baseline.
- **Do** expose state explicitly with text, icon, color, and position together. Running, queued, done, error, selected, disabled, and loading states should be distinguishable without color alone.
- **Do** keep components consistent across Chat, Code, Agent Stack, Marketplace, Projects, Logs, Agents, Agencies, Cowork, and Appearance.
- **Do** use JetBrains Mono only for technical content, not visual personality.
- **Do** make dense screens scannable with alignment, truncation, clear metadata, and stable dimensions.

### Don't:
- **Don't** use generic SaaS decoration, landing-page visual language inside the authenticated app, oversized hero treatments, or identical marketing card grids.
- **Don't** use ornamental gradients, gradient text, default glassmorphism, repeating stripe backgrounds, or purple/cyan "AI toy" aesthetics.
- **Don't** make AI behavior look magical. Show agent, agency, tool, run, permission, progress, failure, retry, and ownership state.
- **Don't** use colored side-stripe borders greater than 1px on cards, list items, callouts, or alerts.
- **Don't** pair a 1px border with a wide decorative shadow on ordinary cards. Use the defined shadow vocabulary only where elevation has a job.
- **Don't** over-round product surfaces. Cards top out at `16px`; standard cards use `12px`; controls usually use `6px` or `8px`.
- **Don't** introduce display fonts, decorative motion, custom form controls, or non-standard modals for flavor.
- **Don't** let text overflow buttons, rows, sidebars, cards, or mobile layouts. Truncate, wrap, or resize the container deliberately.
