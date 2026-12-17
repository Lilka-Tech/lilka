import { z } from 'zod';

export const DotAgentsToolScopeSchema = z.enum(['user', 'project']);
export const DotAgentsToolLinkKindSchema = z.enum(['reexport', 'extended', 'local']);
export const DotAgentsProjectRefSchema = z.string().nullable().optional();

export const ScopedDotAgentsToolSchema = z.object({
  slug: z.string(),
  packSlug: z.string().min(1),
  scope: DotAgentsToolScopeSchema,
  projectId: z.string().nullable(),
  scopeRoot: z.string(),
  relativePath: z.string(),
  absolutePath: z.string(),
  overridesGlobal: z.boolean(),
  overriddenByProject: z.boolean(),
  linkKind: DotAgentsToolLinkKindSchema,
  linkedFrom: z.string().nullable(),
  definition: z.record(z.string(), z.unknown()),
  source: z.string(),
  sourceFiles: z.record(z.string(), z.string()).optional(),
});

export const ScopedDotAgentsToolPackSchema = z.object({
  slug: z.string(),
  scope: DotAgentsToolScopeSchema,
  projectId: z.string().nullable(),
  scopeRoot: z.string(),
  relativePath: z.string(),
  absolutePath: z.string(),
  definition: z.record(z.string(), z.unknown()),
  source: z.string(),
});

export const ScopedDotAgentsToolsSchema = z.object({
  tools: z.array(ScopedDotAgentsToolSchema),
  packs: z.array(ScopedDotAgentsToolPackSchema),
});

export const ListScopedToolsInputSchema = z.object({ projectId: DotAgentsProjectRefSchema });
export const ListProjectToolsInputSchema = z.object({ projectId: z.string().min(1) });
export const ListOfficialPacksInputSchema = z.object({ projectId: DotAgentsProjectRefSchema });
export const OfficialPackSchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  installedInUser: z.boolean(),
});
export const OfficialPacksSchema = z.array(OfficialPackSchema);

export const SaveToolSourceInputSchema = z.object({
  scope: DotAgentsToolScopeSchema,
  projectId: DotAgentsProjectRefSchema,
  slug: z.string().min(1).max(96),
  packSlug: z.string().min(1).max(96),
  source: z.string().min(1),
  extraFiles: z.record(z.string(), z.string()).optional(),
  removeSourceFiles: z.array(z.string()).optional(),
});

export const SaveToolPackSourceInputSchema = z.object({
  scope: DotAgentsToolScopeSchema,
  projectId: DotAgentsProjectRefSchema,
  slug: z.string().min(1).max(96),
  source: z.string().min(1),
});

export const LinkGlobalToolInputSchema = z.object({
  projectId: z.string().min(1),
  globalPackSlug: z.string().min(1).max(96),
  globalToolSlug: z.string().min(1).max(96),
  localSlug: z.string().min(1).max(96).optional(),
  localPackSlug: z.string().min(1).max(96).optional(),
});

export const LinkGlobalPackInputSchema = z.object({
  projectId: z.string().min(1),
  packSlug: z.string().min(1).max(96),
});

export const DeleteScopedToolInputSchema = z.object({
  scope: DotAgentsToolScopeSchema,
  projectId: DotAgentsProjectRefSchema,
  slug: z.string().min(1).max(96),
  packSlug: z.string().min(1).max(96),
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

export const CloneAllGlobalToolsInputSchema = z.object({
  projectId: z.string().min(1),
  overwriteExisting: z.boolean().default(false),
});
export const CloneAllGlobalToolsResponseSchema = z.object({
  packs: z.number().int().nonnegative(),
  files: z.number().int().nonnegative(),
});

export const DotAgentsToolModelsConfigSchema = z.object({
  model: z.string().trim().max(200).nullable().optional(),
  support: z.string().trim().max(200).nullable().optional(),
  decisions: z.string().trim().max(200).nullable().optional(),
  embeddings: z.string().trim().max(200).nullable().optional(),
  transcription: z.string().trim().max(200).nullable().optional(),
  image: z.string().trim().max(200).nullable().optional(),
  vision: z.string().trim().max(200).nullable().optional(),
  audio: z.string().trim().max(200).nullable().optional(),
  audioInput: z.string().trim().max(200).nullable().optional(),
  video: z.string().trim().max(200).nullable().optional(),
  videoInput: z.string().trim().max(200).nullable().optional(),
});

export const UpdateDotAgentsToolModelsInputSchema = z.object({
  scope: DotAgentsToolScopeSchema,
  projectId: DotAgentsProjectRefSchema,
  packSlug: z.string().min(1).max(96),
  toolSlug: z.string().min(1).max(96).nullable().optional(),
  models: DotAgentsToolModelsConfigSchema,
});

export const DotAgentsSdkTypesResponseSchema = z.object({
  files: z.array(z.object({ path: z.string(), content: z.string() })),
  globalTools: z.array(z.object({ alias: z.string(), packSlug: z.string(), slug: z.string() })),
});

export type ListScopedToolsInput = z.infer<typeof ListScopedToolsInputSchema>;
export type ListProjectToolsInput = z.infer<typeof ListProjectToolsInputSchema>;
export type SaveToolSourceInput = z.infer<typeof SaveToolSourceInputSchema>;
export type SaveToolPackSourceInput = z.infer<typeof SaveToolPackSourceInputSchema>;
export type LinkGlobalToolInput = z.infer<typeof LinkGlobalToolInputSchema>;
export type LinkGlobalPackInput = z.infer<typeof LinkGlobalPackInputSchema>;
export type DeleteScopedToolInput = z.infer<typeof DeleteScopedToolInputSchema>;
export type DeleteToolPackInput = z.infer<typeof DeleteToolPackInputSchema>;
export type InstallOfficialPackInput = z.infer<typeof InstallOfficialPackInputSchema>;
export type UninstallToolPackInput = z.infer<typeof UninstallToolPackInputSchema>;
export type UpdateDotAgentsToolModelsInput = z.infer<typeof UpdateDotAgentsToolModelsInputSchema>;
export type CloneAllGlobalToolsInput = z.infer<typeof CloneAllGlobalToolsInputSchema>;
