import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/client/lilka/**/*.{ts,tsx}', './src/client/lilka/index.html'],
  theme: {
    extend: {
      colors: {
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
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        // Domain-specific colors (migrated from tokens.css)
        surface: {
          basis: 'hsl(var(--surface-basis))',
          'container-lowest': 'hsl(var(--surface-container-lowest))',
          'container-low': 'hsl(var(--surface-container-low))',
          container: 'hsl(var(--surface-container))',
          'container-high': 'hsl(var(--surface-container-high))',
          'container-highest': 'hsl(var(--surface-container-highest))',
        },
        success: 'hsl(var(--color-success))',
        warning: 'hsl(var(--color-warning))',
        info: 'hsl(var(--color-info))',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      fontFamily: {
        sans: ['var(--font-family-base)'],
        mono: ['var(--font-family-mono)'],
      },
      transitionDuration: {
        fast: '80ms',
        base: '120ms',
        slow: '200ms',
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
            boxShadow: '0 0 0 2px hsl(var(--primary)), 0 0 8px rgba(100, 140, 255, 0.2)',
          },
          '50%': {
            boxShadow: '0 0 0 2px hsl(var(--primary)), 0 0 16px rgba(100, 140, 255, 0.45)',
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
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
        'typing-bounce': 'typing-bounce 1.4s infinite ease-in-out both',
        'cursor-blink': 'cursor-blink 0.8s infinite',
        'task-pulse': 'task-pulse 2s ease-in-out infinite',
        'task-card-enter': 'task-card-enter 0.3s ease forwards',
        'step-pulse': 'step-pulse 2s ease-in-out infinite',
        'dot-blink': 'dot-blink 1.4s ease-in-out infinite',
        'pulse-execute': 'pulse-execute 1.6s ease-in-out infinite',
        'slide-down': 'slide-down 0.2s ease-out',
        'chat-panel-blink': 'chat-panel-blink 0.8s steps(2) infinite',
        'scale-in': 'scale-in 0.2s ease-out',
        'skeleton-pulse': 'skeleton-pulse 1.5s ease-in-out infinite',
        'settings-skeleton-pulse': 'settings-skeleton-pulse 1.5s ease-in-out infinite',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
