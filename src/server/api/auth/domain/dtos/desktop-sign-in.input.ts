import { z } from 'zod';
export const StartDesktopSignInSchema = z.object({ codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
export const ExchangeDesktopSignInSchema = z
  .object({
    requestId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    codeVerifier: z
      .string()
      .min(43)
      .max(128)
      .regex(/^[A-Za-z0-9._~-]+$/),
  })
  .strict();
export const CompleteDesktopSignInSchema = z
  .object({
    requestId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    credential: z.string().min(1).max(20_000),
  })
  .strict();
