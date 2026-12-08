import { z } from 'zod';

export const DotAgentsToolScopeSchema = z.enum(['user', 'project']);
export const DotAgentsProjectRefSchema = z.string().nullable().optional();

export const ScopedDotAgentsToolSchema = z.object({
  slug: z.string(),
  packSlug: z.string().nullable(),
  scope: DotAgentsToolScopeSchema,
  projectId: z.string().nullable(),
  scopeRoot: z.string(),
  relativePath: z.string(),
  absolutePath: z.string(),
  overridesGlobal: z.boolean(),
  overriddenByProject: z.boolean(),
  definition: z.record(z.string(), z.unknown()),
  sourceFiles: z.record(z.string(), z.string()).optional(),
  yaml: z.string(),
});

export const ScopedDotAgentsToolPackSchema = z.object({
  slug: z.string(),
  scope: DotAgentsToolScopeSchema,
  projectId: z.string().nullable(),
  scopeRoot: z.string(),
  relativePath: z.string(),
  absolutePath: z.string(),
  definition: z.record(z.string(), z.unknown()),
  yaml: z.string(),
});

export const ScopedDotAgentsToolsSchema = z.object({
  tools: z.array(ScopedDotAgentsToolSchema),
  packs: z.array(ScopedDotAgentsToolPackSchema),
});

export const ListScopedToolsInputSchema = z.object({ projectId: DotAgentsProjectRefSchema });
export const ListOfficialPacksInputSchema = z.object({ projectId: DotAgentsProjectRefSchema });
export const OfficialPackSchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  installedInUser: z.boolean(),
});
export const OfficialPacksSchema = z.array(OfficialPackSchema);

export const SaveDeclarativeToolInputSchema = z.object({
  scope: DotAgentsToolScopeSchema,
  projectId: DotAgentsProjectRefSchema,
  slug: z.string().min(1).max(96),
  packSlug: z.string().min(1).max(96).nullable(),
  definition: z.record(z.string(), z.unknown()),
  sourceFiles: z.record(z.string(), z.string()).optional(),
  removeSourceFiles: z.array(z.string()).optional(),
});

export const DeleteScopedToolInputSchema = z.object({
  scope: DotAgentsToolScopeSchema,
  projectId: DotAgentsProjectRefSchema,
  slug: z.string().min(1).max(96),
  packSlug: z.string().min(1).max(96).nullable(),
});

export const SaveToolPackInputSchema = z.object({
  scope: DotAgentsToolScopeSchema,
  projectId: DotAgentsProjectRefSchema,
  slug: z.string().min(1).max(96),
  definition: z.record(z.string(), z.unknown()),
});

export const DeleteToolPackInputSchema = z.object({
  scope: DotAgentsToolScopeSchema,
  projectId: DotAgentsProjectRefSchema,
  slug: z.string().min(1).max(96),
});

export const InstallOfficialPackInputSchema = z.object({
  packSlug: z.string().min(1),
  scope: DotAgentsToolScopeSchema,
  projectId: DotAgentsProjectRefSchema,
});

export const UninstallToolPackInputSchema = z.object({
  packSlug: z.string().min(1),
  scope: DotAgentsToolScopeSchema,
  projectId: DotAgentsProjectRefSchema,
});

export const RestoreDefaultToolsInputSchema = z.object({ overwriteExisting: z.boolean().default(false) });
export const RestoreDefaultToolsResponseSchema = z.object({ totalTools: z.number().int().nonnegative() });

export type ListScopedToolsInput = z.infer<typeof ListScopedToolsInputSchema>;
export type SaveDeclarativeToolInput = z.infer<typeof SaveDeclarativeToolInputSchema>;
export type DeleteScopedToolInput = z.infer<typeof DeleteScopedToolInputSchema>;
export type SaveToolPackInput = z.infer<typeof SaveToolPackInputSchema>;
export type DeleteToolPackInput = z.infer<typeof DeleteToolPackInputSchema>;
export type InstallOfficialPackInput = z.infer<typeof InstallOfficialPackInputSchema>;
export type UninstallToolPackInput = z.infer<typeof UninstallToolPackInputSchema>;
