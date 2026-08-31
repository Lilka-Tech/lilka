import { z } from 'zod';

/**
 * DTOs for the Computer Use per-app permission router. Kept in the tools module's
 * inbound/dtos folder alongside the other tool DTOs so nestjs-trpc codegen picks
 * them up.
 */

export const AppPermissionListResponseSchema = z.object({
  alwaysAllowed: z.array(z.string()),
});
export type AppPermissionListResponse = z.infer<typeof AppPermissionListResponseSchema>;

export const AlwaysAllowAppSchema = z.object({
  appName: z.string().min(1),
});
export type AlwaysAllowAppInput = z.infer<typeof AlwaysAllowAppSchema>;

export const RevokeAppSchema = z.object({
  appName: z.string().min(1),
});
export type RevokeAppInput = z.infer<typeof RevokeAppSchema>;

export const AlwaysAllowAppResponseSchema = z.object({
  granted: z.boolean(),
  reason: z.enum(['blocked']).optional(),
  alwaysAllowed: z.array(z.string()),
});
export type AlwaysAllowAppResponse = z.infer<typeof AlwaysAllowAppResponseSchema>;
