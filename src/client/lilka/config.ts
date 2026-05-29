import { env } from './lib/env';

const TRPC_URL = env.VITE_TRPC_URL || '/trpc';
const API_URL = env.VITE_API_URL || 'http://localhost:3001/trpc';

export const config = {
  trpcUrl: TRPC_URL,
  apiUrl: API_URL,
} as const;

export type Config = typeof config;
