import { z } from 'zod';

const envSchema = z.object({
  VITE_TRPC_URL: z.string().url().optional(),
  VITE_API_URL: z.string().min(1).optional(),
  VITE_AUTH0_DOMAIN: z.string().min(1).optional(),
  VITE_AUTH0_CLIENT_ID: z.string().min(1).optional(),
  VITE_AUTH0_AUDIENCE: z.string().min(1).optional(),
});

// @ts-expect-error import.meta.env is provided by Vite at runtime
export const env = envSchema.parse(import.meta.env);
