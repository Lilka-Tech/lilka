import { z } from 'zod';

export const CreateProjectSecretInputSchema = z.object({
  projectId: z.string(),
  name: z.string().min(1).max(128),
  value: z.string().min(1),
});
export type CreateProjectSecretInput = z.infer<typeof CreateProjectSecretInputSchema>;

export const ListProjectSecretsInputSchema = z.object({
  projectId: z.string(),
});
export type ListProjectSecretsInput = z.infer<typeof ListProjectSecretsInputSchema>;

export const ProjectSecretIdInputSchema = z.object({
  projectId: z.string(),
  secretId: z.string(),
});
export type ProjectSecretIdInput = z.infer<typeof ProjectSecretIdInputSchema>;

export const ProjectSecretMetadataOutputSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  version: z.number(),
  status: z.enum(['active', 'revoked']),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CreatedProjectSecretOutputSchema = z.object({ id: z.string() });

export const RevealProjectSecretOutputSchema = z.object({ value: z.string() });

export const ProjectSecretMutationSuccessSchema = z.object({
  success: z.boolean(),
});

// --- User-scoped secret DTOs (personal secrets usable by any agent/script) ---

export const CreateUserSecretInputSchema = z.object({
  name: z.string().min(1).max(128),
  value: z.string().min(1),
});
export type CreateUserSecretInput = z.infer<typeof CreateUserSecretInputSchema>;

export const UserSecretIdInputSchema = z.object({ secretId: z.string() });
export type UserSecretIdInput = z.infer<typeof UserSecretIdInputSchema>;

// --- User-in-project secret DTOs (personal secrets scoped to one project, AD-022) ---

export const CreateUserProjectSecretInputSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().min(1).max(128),
  value: z.string().min(1),
});
export type CreateUserProjectSecretInput = z.infer<typeof CreateUserProjectSecretInputSchema>;

export const ListUserProjectSecretsInputSchema = z.object({ projectId: z.string().min(1) });
export type ListUserProjectSecretsInput = z.infer<typeof ListUserProjectSecretsInputSchema>;

export const UserProjectSecretIdInputSchema = z.object({ projectId: z.string().min(1), secretId: z.string() });
export type UserProjectSecretIdInput = z.infer<typeof UserProjectSecretIdInputSchema>;

export const UserSecretMetadataOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.number(),
  status: z.enum(['active', 'revoked']),
  createdAt: z.string(),
  updatedAt: z.string(),
});

// --- Secret sharing DTOs (in-tenant) ---

export const ShareSecretInputSchema = z.object({
  secretId: z.string(),
  granteeUserId: z.string(),
});
export type ShareSecretInput = z.infer<typeof ShareSecretInputSchema>;

export const ListSecretSharesInputSchema = z.object({ secretId: z.string() });
export type ListSecretSharesInput = z.infer<typeof ListSecretSharesInputSchema>;

export const RevealSharedSecretInputSchema = z.object({ secretId: z.string() });
export type RevealSharedSecretInput = z.infer<typeof RevealSharedSecretInputSchema>;

export const SecretShareOutputSchema = z.object({
  id: z.string(),
  secretId: z.string(),
  granteeUserId: z.string(),
  createdAt: z.string(),
});

export const SharedSecretOutputSchema = z.object({
  secretId: z.string(),
  grantorUserId: z.string(),
  createdAt: z.string(),
  name: z.string(),
  version: z.number().int().positive(),
  status: z.enum(['active', 'revoked']),
});
