import { z } from 'zod';
import {
  NativePluginFormatSchema,
  PluginCompatibilitySchema,
  PluginComponentKindSchema,
  PluginDiagnosticSchema,
  PluginScopeSchema,
  PluginStatusSchema,
} from '../domain/plugin.types';

export const InspectPluginInputSchema = z.object({ sourcePath: z.string().min(1), format: NativePluginFormatSchema.optional() });
export const ImportPluginInputSchema = InspectPluginInputSchema.extend({ scope: PluginScopeSchema, projectId: z.uuid().nullable().optional() });
export const PluginIdInputSchema = z.object({ pluginId: z.uuid() });
export const SetPluginTrustInputSchema = PluginIdInputSchema.extend({ trusted: z.boolean() });
export const RollbackPluginInputSchema = PluginIdInputSchema.extend({ versionId: z.uuid() });
export const ActivatePluginVersionInputSchema = RollbackPluginInputSchema;
export const BindPluginComponentInputSchema = z.object({ componentId: z.uuid(), agentId: z.uuid() });
export const UnbindPluginComponentInputSchema = BindPluginComponentInputSchema;
export const AgentPluginBindingsInputSchema = z.object({ agentId: z.uuid() });
export const SetPluginSecretInputSchema = PluginIdInputSchema.extend({ name: z.string().regex(/^[A-Z_][A-Z0-9_]*$/), value: z.string().min(1).max(100_000) });
export const DeletePluginSecretInputSchema = SetPluginSecretInputSchema.omit({ value: true });
export const PluginSecretStatusSchema = z.object({ name: z.string(), configured: z.boolean(), updatedAt: z.coerce.date().nullable() });
export const PluginComponentResponseSchema = z.object({
  id: z.uuid().optional(),
  ref: z.string(),
  namespace: z.string(),
  kind: PluginComponentKindSchema,
  name: z.string(),
  description: z.string(),
  sourcePath: z.string().nullable(),
  compatibility: PluginCompatibilitySchema,
  config: z.record(z.string(), z.unknown()),
  requiredSecrets: z.array(z.string()),
  projectionId: z.uuid().nullable().optional(),
  projectionType: z.enum(['skill', 'mcp', 'agent', 'command', 'trigger', 'hook']).nullable().optional(),
});
export const PluginInspectionResponseSchema = z.object({
  format: NativePluginFormatSchema,
  name: z.string(),
  version: z.string(),
  description: z.string(),
  license: z.string().nullable(),
  manifestPath: z.string(),
  components: z.array(PluginComponentResponseSchema.omit({ id: true, projectionId: true, projectionType: true })),
  diagnostics: z.array(PluginDiagnosticSchema),
  systemBehaviors: z.record(z.string(), z.unknown()).optional(),
});
export const GitPluginInspectionResponseSchema = PluginInspectionResponseSchema.extend({
  repository: z.string(),
  resolvedRef: z.string(),
  pluginPath: z.string().optional(),
  marketplace: z
    .object({
      format: NativePluginFormatSchema,
      plugins: z.array(z.object({ name: z.string(), description: z.string(), sourcePath: z.string() })),
    })
    .optional(),
});
export const PluginResponseSchema = z.object({
  id: z.uuid(),
  namespace: z.string(),
  name: z.string(),
  description: z.string(),
  format: NativePluginFormatSchema,
  scope: PluginScopeSchema,
  projectId: z.uuid().nullable(),
  status: PluginStatusSchema,
  trusted: z.boolean(),
  degradedReason: z.string().nullable(),
  activeVersionId: z.uuid().nullable(),
  pendingVersionId: z.uuid().nullable(),
  version: z.string(),
  digest: z.string(),
  provenance: z.string(),
  license: z.string().nullable(),
  diagnostics: z.array(PluginDiagnosticSchema),
  components: z.array(PluginComponentResponseSchema),
  secrets: z.array(PluginSecretStatusSchema),
});
export const PluginListResponseSchema = z.array(PluginResponseSchema);
export const PluginBindingResponseSchema = z.object({
  id: z.uuid(),
  pluginId: z.uuid(),
  componentId: z.uuid(),
  agentId: z.uuid(),
  permissionId: z.uuid().nullable(),
  active: z.boolean(),
  degradedReason: z.string().nullable(),
});
export const AgentPluginBindingResponseSchema = PluginBindingResponseSchema.extend({
  pluginName: z.string(),
  pluginNamespace: z.string(),
  componentRef: z.string(),
  componentNamespace: z.string(),
  componentKind: PluginComponentKindSchema,
  pluginStatus: PluginStatusSchema,
  pluginVersion: z.string().nullable(),
});
export const PluginVersionResponseSchema = z.object({
  id: z.uuid(),
  pluginId: z.uuid(),
  version: z.string(),
  format: NativePluginFormatSchema,
  digest: z.string(),
  manifestPath: z.string(),
  license: z.string().nullable(),
  diagnostics: z.array(PluginDiagnosticSchema),
  provenance: z.string(),
  createdAt: z.coerce.date(),
});
export const PluginVersionDiffSchema = z.object({
  pluginId: z.uuid(),
  fromVersionId: z.uuid().nullable(),
  toVersionId: z.uuid(),
  components: z.object({ added: z.array(z.string()), removed: z.array(z.string()), changed: z.array(z.string()) }),
  commands: z.object({ added: z.array(z.string()), removed: z.array(z.string()) }),
  hosts: z.object({ added: z.array(z.string()), removed: z.array(z.string()) }),
  paths: z.object({ added: z.array(z.string()), removed: z.array(z.string()) }),
  secrets: z.object({ added: z.array(z.string()), removed: z.array(z.string()) }),
});

export const InspectPluginFromGitInputSchema = z.object({
  repo: z.string().min(1).max(500),
  format: z.enum(['codex', 'claude']).optional(),
  pluginName: z.string().min(1).max(200).optional(),
});

export const ImportPluginFromGitInputSchema = InspectPluginFromGitInputSchema.extend({
  scope: z.enum(['personal', 'project']),
  projectId: z.uuid().nullable().optional(),
});
