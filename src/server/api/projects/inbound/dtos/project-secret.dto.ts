import { z } from 'zod';

export const CreateProjectSecretInputSchema = z.object({
  projectId: z.string(),
  name: z.string().min(1).max(128),
  value: z.string().min(1),
});
export type CreateProjectSecretInput = z.infer<typeof CreateProjectSecretInputSchema>;

export const ListProjectSecretsInputSchema = z.object({ projectId: z.string() });
export type ListProjectSecretsInput = z.infer<typeof ListProjectSecretsInputSchema>;

export const ProjectSecretIdInputSchema = z.object({ projectId: z.string(), secretId: z.string() });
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

export const ProjectSecretMutationSuccessSchema = z.object({ success: z.boolean() });
