import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/client/lilka/**/*.{ts,tsx}', './src/client/lilka/index.html', './node_modules/streamdown/dist/*.js'],
  theme: {
    extend: {
      colors: {
        border: 'var(--lk-border)',
        input: 'var(--lk-border)',
        ring: 'var(--lk-accent)',
        background: 'var(--lk-bg)',
        foreground: 'var(--lk-fg)',
        sidebar: 'var(--lk-bg-2-solid)',
        primary: {
          DEFAULT: 'var(--lk-fg)',
          foreground: 'var(--lk-bg)',
        },
        secondary: {
          DEFAULT: 'var(--lk-bg-2)',
          foreground: 'var(--lk-fg-2)',
        },
        destructive: {
          DEFAULT: 'var(--lk-err)',
          foreground: 'var(--lk-bg)',
        },
        muted: {
          DEFAULT: 'var(--lk-bg-3)',
          foreground: 'var(--lk-fg-3)',
        },
        accent: {
          DEFAULT: 'var(--lk-bg-3)',
          foreground: 'var(--lk-fg)',
        },
        popover: {
          DEFAULT: 'var(--lk-panel)',
          foreground: 'var(--lk-fg)',
        },
        card: {
          DEFAULT: 'var(--lk-panel)',
          foreground: 'var(--lk-fg)',
        },
        bg: 'var(--bg)',
        surface: {
          DEFAULT: 'var(--surface)',
          raised: 'var(--surface-raised)',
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
        'border-strong': 'var(--lk-border-strong)',
        brand: {
          DEFAULT: 'var(--lk-accent)',
          foreground: 'var(--lk-on-accent)',
          ink: 'var(--lk-accent-ink)',
          moss: 'var(--lk-moss)',
        },
        success: 'var(--lk-ok)',
        warning: 'var(--lk-run)',
        info: 'var(--lk-info)',
        error: 'var(--lk-err)',
        err: 'var(--lk-err)',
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
        display: ['var(--lk-ff-display)', '"Oswald"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['var(--lk-ff)'],
        mono: ['var(--lk-ff-mono)'],
        editorial: ['var(--lk-ff-display)', '"Oswald"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        xs: ['var(--text-xs)', { lineHeight: '1.4' }],
        sm: ['var(--text-sm)', { lineHeight: '1.5' }],
        base: ['var(--text-base)', { lineHeight: 'var(--leading-body)' }],
        lg: ['var(--text-lg)', { lineHeight: '1.5' }],
        xl: ['var(--text-xl)', { lineHeight: '1.4' }],
        '2xl': ['var(--text-2xl)', { lineHeight: '1.3' }],
        '3xl': ['var(--text-3xl)', { lineHeight: '1.2' }],
        '4xl': ['var(--text-4xl)', { lineHeight: '1.1' }],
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
        sm: 'var(--lk-sh-1)',
        DEFAULT: 'var(--lk-sh-2)',
        md: 'var(--lk-sh-2)',
        lg: 'var(--lk-sh-3)',
        xl: 'var(--lk-sh-pop)',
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
        base: '220ms',
        '80': '80ms',
        '120': '120ms',
        '180': '180ms',
      },
      keyframes: {
        'typing-bounce': {
          '0%, 80%, 100%': { opacity: '0.25', transform: 'scale(0.8)' },
          '40%': { opacity: '1', transform: 'scale(1)' },
        },
        'cursor-blink': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.2' },
        },
      },
      animation: {
        'typing-bounce': 'typing-bounce 1.4s infinite ease-in-out both',
        'cursor-blink': 'cursor-blink 0.8s infinite',
      },
    },
  },
  plugins: [],
};

export default config;
