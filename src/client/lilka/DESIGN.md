# Lilka UI foundation

The app UI is one design system. This file is the contract; `globals.css` is the
single source of truth for tokens. The goal is a minimal, dense desktop tool in
the spirit of Zed: quiet chrome, one accent, text first, no decoration that does
not carry meaning.

## Token layers

`globals.css` `:root` (and `.dark`) defines, in this order:

1. **Primitive scale** — `--lk-bg-*`, `--lk-fg-*`, `--lk-border*`, status colors
   (`--lk-ok/run/err/info` + `-soft`), radii `--lk-r-*`, shadows `--lk-sh-*`,
   fonts `--lk-ff*`, z-index `--lk-z-*`.
2. **Semantic aliases** — legacy names (`--lk-warn`, `--lk-danger`,
   `--lk-warning`, `--lk-surface`, `--lk-text-muted`, …) mapped onto the
   primitive scale. They exist for compatibility only; new code uses the
   canonical name.
3. **Tailwind bridge** — `--text-*`, `--space-*`, `--surface-*`, `--fg*`,
   `--radius-*`, `--shadow-*`, `--ease-*`. `tailwind.config.ts` consumes these;
   if one is missing the utility silently computes to nothing.

Rules:

- Never reference a token that is not defined. `test/unit/client/lilka/design-tokens.test.ts`
  fails the build when a `var(--…)` in CSS or the Tailwind config has no
  definition and is not explicitly runtime-injected.
- Never hardcode a color, font size, radius, spacing or z-index in a component
  when a token exists. Runtime-injected tokens must be prefixed and listed in
  that test.
- Status colors have one vocabulary: `ok`, `run`, `err`, `info`. Do not invent
  `danger`/`warning`/`error` palettes.

## Type

- Family: `Inter` (bundled variable font) for UI, `IBM Plex Mono` for code and
  data. Both are shipped with the app; never load a font from a CDN.
- Base size is 13px (`body`), line-height 1.5.
- Scale: 10 / 11 / 12 / 13 / 15 / 18 / 22. Body and controls use 12–13; 10–11 is
  reserved for metadata and micro-labels.
- Weights: 400 / 500 / 600. Avoid intermediate values (550, 650) in new code.

## Space and density

- Scale: 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 / 96. Common gaps are 4, 8, 12.
- This is a desktop tool: default control height is **32px**, compact **26px**.
  44px is a touch target, not a desktop default.
- Rows are 24–30px; toolbars 28–40px; the titlebar is 40px.

## Layout

- Static layout goes through `components/ui/layout.tsx` (`Stack`, `Inline`,
  `Grid`) or a feature CSS module. The allowed spacing values are the measured
  scale: 0, 2, 4, 6, 8, 10, 12, 16, 20, 24.
- Inline `style` is only for dynamic values (measured sizes, transforms,
  runtime CSS variables) or properties the primitives do not cover. Never for a
  static color, font, padding or border.
- The ratchet in `test/unit/client/lilka/style-budget.test.ts` enforces that the
  inline-style and literal-color counts only go down. A change that raises them
  must use a token, a primitive or a CSS module instead.

## Shape and elevation

- Radii: 4 (inputs/rows) / 6 (buttons, cards) / 8 (panels) / 12 (dialogs).
- Elevation is a signal, not decoration: `--lk-sh-1` for controls,
  `--lk-sh-2` for popovers, `--lk-sh-pop` for dialogs. No colored glows.
- Glass (`backdrop-filter`) is reserved for chrome floating over a user
  background (titlebar, sidebars, panels). Never apply it to every control.

## Components

- `components/atoms/Button` (`.lk-btn`) is the only button.
  `components/ui/button.tsx` is a dead shadcn remnant and must not be used.
- `components/ui/Dialog` (`dialog.tsx`) is the only modal. It is built on the
  native `<dialog>`: focus trap, Escape, inert background and top layer come from
  the browser. Never re-implement an overlay, focus trap or z-index for a modal.
  Give every dialog an accessible name (title or `ariaLabel`).
- `components/ui/layout.tsx` (`Stack`, `Inline`, `Grid`) owns static layout.
- `components/ui/text.tsx` (`Text`) owns the readable type scale and semantic
  tones; `components/ui/panel.tsx` (`Panel`) owns bordered surfaces.
- `components/ui/EmptyState` and `InlineStatus` are the state vocabulary;
  `components/ui/Skeleton` is the loading placeholder. Menus use `role="menu"`
  with roving focus; tabs use `role="tablist"`.
- Icons come from `components/atoms/Icon` (`iconMap`). Do not import icon sets
  directly in features (`test/unit/client/lilka/icon-imports.test.ts` enforces it).

## Customization contract

The app is themeable in three independent dimensions. Components must stay
neutral so every dimension can change without touching them.

- **Color themes** only set `--lk-*` tokens at runtime
  (`applyThemeSurfaceTokens`). Surface tokens are split into a solid base
  (`--lk-*-solid`) and a translucent glass paint. A component that hardcodes a
  color opts out of theming; a component that reads a token adapts to any theme.
  Missing tokens fall back to `:root` defaults, so themes may be partial.
- **Backgrounds** render behind the interface (`BackgroundCanvas`). Chrome may be
  translucent; reading and content surfaces use the solid tokens so text stays
  legible over any wallpaper. Respect `prefers-reduced-transparency` and the
  user's readability preferences.
- **Icon themes** replace file and folder icons through
  `resolveAppearanceFileIcon`. UI glyphs always come from the `Icon` registry;
  never render an inline SVG in a feature.
- **Readability preferences** (font size, density, motion) are injected as
  `--lk-chat-*` variables. Text that must scale with them uses those variables
  or `em`, never a fixed px size that ignores the preference.
- Components must not assume a light or dark background, a specific accent, or
  that a custom theme matches the default palette.

## Interaction

- Every interactive element has: default, hover, focus-visible, active, disabled,
  and (when async) pending states.
- `:focus-visible` always shows a visible ring; never remove an outline without
  a replacement.
- Respect `prefers-reduced-motion`, `prefers-reduced-transparency` and
  `forced-colors` (global guards exist; do not bypass them with inline styles).
- Destructive actions use `ConfirmDialog`, never `window.confirm`.

## Keyboard

The command palette (⌘K / ⌘⇧P) is the primary accelerator surface. Register
commands with `useCommandPalette().register([...])` instead of adding another
ad-hoc `keydown` listener. Shortcuts shown in the UI use the `Kbd` atom.
