const TRPC_URL =
  typeof window !== 'undefined'
    ? (window as any).__env?.VITE_TRPC_URL || 'http://localhost:3000/trpc'
    : 'http://localhost:3000/trpc';

export const config = {
  trpcUrl: TRPC_URL,
} as const;

export type Config = typeof config;
