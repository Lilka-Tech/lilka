import typography from '@tailwindcss/typography';
import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/client/website/**/*.{ts,tsx}', './src/client/website/index.html'],
  theme: { extend: {} },
  plugins: [typography],
};

export default config;
