import type { Config } from 'tailwindcss';

/**
 * Lilka 2.0 — Tailwind configuration
 *
 * Design system: "Editorial IDE". Dark-mode first. Warm-obsidian base,
 * electric amber accent, muted teal secondary, warm paper foreground.
 *
 * Tokens live in src/client/lilka/globals.css. This config wires:
 *   1. Shadcn color aliases (hsl(var(--name))) — kept intact so shadcn
 *      components (button, badge, card, dialog, …) continue to work.
 *   2. Lilka 2.0 semantic aliases (bg, surface, fg, fg-muted, …) exposed
 *      as Tailwind utilities for Phase-2B polish.
 *   3. Typography stack — display serif (Instrument Serif), body sans
 *      (Geist), mono (JetBrains Mono). Fonts are loaded in index.html.
 *   4. Motion curves and duration tokens — physics-based easing.
 */
const config: Config = {
  darkMode: 'class',
  content: ['./src/client/lilka/**/*.{ts,tsx}', './src/client/lilka/index.html'],
  theme: {
    extend: {
      colors: {
        /* ---------- Shadcn aliases (HSL-backed) ---------- */
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
          hover: 'var(--accent-hover)',
          muted: 'var(--accent-muted)',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },

        /* ---------- Lilka 2.0 semantic aliases ---------- */
        bg: 'var(--bg)',
        surface: {
          DEFAULT: 'var(--surface)',
          raised: 'var(--surface-raised)',
          /* Legacy surface ramp (pre-2.0) — preserved for Phase-2B migration */
          basis: 'var(--surface-basis)',
          'container-lowest': 'var(--surface-container-lowest)',
          'container-low': 'var(--surface-container-low)',
          container: 'var(--surface-container)',
          'container-high': 'var(--surface-container-high)',
          'container-highest': 'var(--surface-container-highest)',
        },
        fg: {
          DEFAULT: 'var(--fg)',
          muted: 'var(--fg-muted)',
          subtle: 'var(--fg-subtle)',
        },
        'border-strong': 'var(--border-strong)',

        /* Status (HSL-triplet-backed for consistency with shadcn) */
        success: 'hsl(var(--color-success))',
        warning: 'hsl(var(--color-warning))',
        info: 'hsl(var(--color-info))',
        error: 'var(--error)',
      },

      borderRadius: {
        none: '0',
        sm: 'var(--radius-sm)',
        DEFAULT: 'var(--radius-md)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        full: 'var(--radius-full)',
      },

      fontFamily: {
        display: ['"Instrument Serif"', 'ui-serif', 'Georgia', 'serif'],
        sans: ['Geist', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Fira Code"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
        editorial: ['"Instrument Serif"', 'ui-serif', 'serif'],
      },

      fontSize: {
        xs: ['var(--text-xs)', { lineHeight: '1.4' }],
        sm: ['var(--text-sm)', { lineHeight: '1.5' }],
        base: ['var(--text-base)', { lineHeight: 'var(--leading-body)' }],
        lg: ['var(--text-lg)', { lineHeight: '1.5' }],
        xl: ['var(--text-xl)', { lineHeight: '1.4' }],
        '2xl': ['var(--text-2xl)', { lineHeight: '1.3' }],
        '3xl': ['var(--text-3xl)', { lineHeight: '1.2', letterSpacing: '-0.015em' }],
        '4xl': ['var(--text-4xl)', { lineHeight: '1.1', letterSpacing: '-0.02em' }],
      },

      spacing: {
        '1': 'var(--space-1)',
        '2': 'var(--space-2)',
        '3': 'var(--space-3)',
        '4': 'var(--space-4)',
        '6': 'var(--space-6)',
        '8': 'var(--space-8)',
        '12': 'var(--space-12)',
        '16': 'var(--space-16)',
        '24': 'var(--space-24)',
      },

      boxShadow: {
        sm: 'var(--shadow-sm)',
        DEFAULT: 'var(--shadow-md)',
        md: 'var(--shadow-md)',
        lg: 'var(--shadow-lg)',
        xl: 'var(--shadow-xl)',
        glow: 'var(--shadow-glow)',
        'glow-teal': 'var(--shadow-glow-teal)',
        none: 'none',
      },

      transitionTimingFunction: {
        out: 'var(--ease-out)',
        'in-out': 'var(--ease-in-out)',
        spring: 'var(--ease-spring)',
      },

      transitionDuration: {
        fast: '120ms',
        DEFAULT: '220ms',
        slow: '420ms',
        /* Legacy aliases — kept to avoid breaking Phase-1 .tsx callsites */
        base: '220ms',
        '80': '80ms',
        '120': '120ms',
        '180': '180ms',
      },

      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
        'typing-bounce': {
          '0%, 80%, 100%': { opacity: '0.25', transform: 'scale(0.8)' },
          '40%': { opacity: '1', transform: 'scale(1)' },
        },
        'cursor-blink': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.2' },
        },
        'task-pulse': {
          '0%, 100%': { boxShadow: '0 0 0 0 transparent' },
          '50%': { boxShadow: '0 0 8px color-mix(in srgb, hsl(var(--color-warning)) 20%, transparent)' },
        },
        'task-card-enter': {
          from: { opacity: '0', transform: 'translateY(-8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'step-pulse': {
          '0%, 100%': { boxShadow: '0 0 8px color-mix(in srgb, hsl(var(--color-warning)) 15%, transparent)' },
          '50%': { boxShadow: '0 0 16px color-mix(in srgb, hsl(var(--color-warning)) 35%, transparent)' },
        },
        'dot-blink': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.3' },
        },
        'pulse-execute': {
          '0%, 100%': {
            boxShadow: '0 0 0 2px hsl(var(--primary)), 0 0 8px rgba(255, 107, 26, 0.25)',
          },
          '50%': {
            boxShadow: '0 0 0 2px hsl(var(--primary)), 0 0 18px rgba(255, 107, 26, 0.5)',
          },
        },
        'slide-down': {
          from: { opacity: '0', transform: 'translateY(-20px) scale(0.98)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'chat-panel-blink': {
          '0%': { opacity: '1' },
          '50%': { opacity: '0' },
        },
        'scale-in': {
          from: { opacity: '0', transform: 'scale(0.96)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'skeleton-pulse': {
          '0%, 100%': { opacity: '0.4' },
          '50%': { opacity: '0.8' },
        },
        'settings-skeleton-pulse': {
          '0%, 100%': { opacity: '0.4' },
          '50%': { opacity: '0.8' },
        },
        'grain-shift': {
          '0%, 100%': { transform: 'translate(0, 0)' },
          '25%': { transform: 'translate(-2%, 1%)' },
          '50%': { transform: 'translate(1%, -1%)' },
          '75%': { transform: 'translate(-1%, 2%)' },
        },
      },

      animation: {
        'accordion-down': 'accordion-down 0.2s var(--ease-out)',
        'accordion-up': 'accordion-up 0.2s var(--ease-out)',
        'typing-bounce': 'typing-bounce 1.4s infinite ease-in-out both',
        'cursor-blink': 'cursor-blink 0.8s infinite',
        'task-pulse': 'task-pulse 2s ease-in-out infinite',
        'task-card-enter': 'task-card-enter 0.3s var(--ease-out) forwards',
        'step-pulse': 'step-pulse 2s ease-in-out infinite',
        'dot-blink': 'dot-blink 1.4s ease-in-out infinite',
        'pulse-execute': 'pulse-execute 1.6s ease-in-out infinite',
        'slide-down': 'slide-down 0.22s var(--ease-out)',
        'chat-panel-blink': 'chat-panel-blink 0.8s steps(2) infinite',
        'scale-in': 'scale-in 0.22s var(--ease-out)',
        'skeleton-pulse': 'skeleton-pulse 1.5s ease-in-out infinite',
        'settings-skeleton-pulse': 'settings-skeleton-pulse 1.5s ease-in-out infinite',
        'grain-shift': 'grain-shift 8s steps(4) infinite',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
