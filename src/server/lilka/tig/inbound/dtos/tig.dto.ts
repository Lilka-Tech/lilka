import { z } from 'zod';

export const TigRootSchema = z.object({
  id: z.string(), projectId: z.string(), name: z.string(), status: z.string(), integrationError: z.string().nullable().optional(),
  createdAt: z.coerce.date(), updatedAt: z.coerce.date(),
});
export const TigRootMemberSchema = z.object({
  id: z.string(), rootId: z.string(), repositoryId: z.string(), repositoryPath: z.string(), repositoryRelativePath: z.string(),
  materializedPath: z.string(), currentCheckpointId: z.string().nullable().optional(), legacyWorkspaceRootId: z.string().nullable().optional(),
  status: z.string(), integrationError: z.string().nullable().optional(), createdAt: z.coerce.date(), updatedAt: z.coerce.date(),
});
export const TigScopeSchema = z.object({
  id: z.string(), projectId: z.string(), tigRootId: z.string().nullable().optional(), tigSessionId: z.string().nullable().optional(),
  rootCheckpointId: z.string().nullable().optional(), currentCheckpointId: z.string().nullable().optional(), gitHeadSha: z.string().nullable().optional(),
}).passthrough();
export const ProjectIdInput = z.object({ projectId: z.string().uuid(), includeArchived: z.boolean().optional() });
export const SetActiveRootInput = z.object({ projectId: z.string().uuid(), rootId: z.string().min(1) });
export const RootIdInput = z.object({ id: z.string().min(1) });
export const CreateRootInput = z.object({ projectId: z.string().uuid(), name: z.string().trim().min(1).max(100), sourceRootId: z.string().min(1).nullable().optional() });
export const RenameRootInput = z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(100) });
export const TigRootStatusSchema = z.object({ root: TigRootSchema, members: z.array(TigRootMemberSchema), activeScopes: z.number().int() });
export const TigReadinessSchema = z.object({
  ready: z.boolean(), checkedAt: z.coerce.date(),
  failures: z.array(z.object({ code: z.string(), message: z.string(), count: z.number().int().optional() })),
  metrics: z.object({ projectsWithoutPrincipal: z.number().int(), activeScopesWithoutSession: z.number().int(), missingPrivateRefs: z.number().int(), membersWithoutCheckpoint: z.number().int() }),
});
