import { z } from 'zod';

export const TenantRoleSchema = z.enum(['owner', 'admin', 'member', 'billing', 'viewer']);
export const TenantOutputSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  type: z.enum(['personal', 'organization']),
  status: z.enum(['active', 'suspended', 'closed']),
  role: TenantRoleSchema,
});
export const ChangeTenantMemberRoleSchema = z.object({ userId: z.string().uuid(), role: TenantRoleSchema });
export const RemoveTenantMemberSchema = z.object({ userId: z.string().uuid() });
export const TransferTenantOwnershipSchema = z.object({ nextOwnerId: z.string().uuid() });
export const SuccessSchema = z.object({ success: z.literal(true) });
export const InviteTenantMemberSchema = z.object({ email: z.string().email(), role: TenantRoleSchema.exclude(['owner']) });
export const InviteTenantMemberOutputSchema = z.object({ token: z.string(), expiresAt: z.string().datetime() });
export const AcceptTenantInviteSchema = z.object({ token: z.string().min(32) });
export type ChangeTenantMemberRole = z.infer<typeof ChangeTenantMemberRoleSchema>;
export type RemoveTenantMember = z.infer<typeof RemoveTenantMemberSchema>;
export type TransferTenantOwnership = z.infer<typeof TransferTenantOwnershipSchema>;
export type InviteTenantMember = z.infer<typeof InviteTenantMemberSchema>;
