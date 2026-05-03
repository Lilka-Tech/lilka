import typography from '@tailwindcss/typography';
import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/client/website/**/*.{ts,tsx}', './src/client/website/index.html'],
  theme: {
    extend: {
      colors: {
        bg: '#000000',
        surface: '#111111',
        primary: '#FF6B1A',
        fg: '#FFFFFF',
        'fg-muted': '#A3A3A3',
      },
      fontFamily: {
        display: ['"Instrument Serif"', 'ui-serif', 'Georgia', 'serif'],
        sans: ['Geist', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [typography],
};

export default config;
