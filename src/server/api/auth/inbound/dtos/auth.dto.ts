import { z } from 'zod';

export const SignInWithGoogleInputSchema = z.object({
  idToken: z.string().min(1),
});
export type SignInWithGoogleInput = z.infer<typeof SignInWithGoogleInputSchema>;

export const RefreshAuthSessionInputSchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshAuthSessionInput = z.infer<typeof RefreshAuthSessionInputSchema>;

export const SignOutInputSchema = z.object({
  refreshToken: z.string().min(1),
});
export type SignOutInput = z.infer<typeof SignOutInputSchema>;

export const AuthSessionUserSchema = z.object({
  sub: z.string(),
  name: z.string(),
  email: z.string(),
  picture: z.string().nullable(),
});

export const AuthSessionResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().int().positive(),
  refreshExpiresIn: z.number().int().positive(),
  user: AuthSessionUserSchema,
});

export const SignOutResponseSchema = z.object({
  success: z.literal(true),
});

export {
  StartDesktopSignInSchema,
  ExchangeDesktopSignInSchema,
} from '../../domain/dtos/desktop-sign-in.input';
export const StartDesktopSignInResponseSchema = z.object({
  requestId: z.string(),
  expiresAt: z.iso.datetime(),
});
export const ExchangeDesktopSignInResponseSchema = z.union([
  z.object({ ready: z.literal(false) }),
  z.object({ ready: z.literal(true), session: AuthSessionResponseSchema }),
]);
