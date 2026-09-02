import { z } from 'zod';
import type { SystemBehaviorPackage } from '@/server/shared/schemas/system-behavior-package.schema';

export const NativePluginFormatSchema = z.enum(['codex', 'claude']);
export const PluginScopeSchema = z.enum(['personal', 'project']);
export const PluginStatusSchema = z.enum(['imported', 'review-required', 'active', 'disabled', 'incompatible', 'corrupted', 'removed']);
export const PluginComponentKindSchema = z.enum(['skill', 'mcp', 'agent', 'hook', 'command', 'lsp', 'app', 'monitor', 'unknown']);
export const PluginCompatibilitySchema = z.enum(['supported', 'unsupported', 'invalid']);

export const PluginDiagnosticSchema = z.object({
  code: z.string(),
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string(),
  path: z.string().nullable().optional(),
});

export type NativePluginFormat = z.infer<typeof NativePluginFormatSchema>;
export type PluginScope = z.infer<typeof PluginScopeSchema>;
export type PluginStatus = z.infer<typeof PluginStatusSchema>;
export type PluginComponentKind = z.infer<typeof PluginComponentKindSchema>;
export type PluginDiagnostic = z.infer<typeof PluginDiagnosticSchema>;

export type NativePluginComponentDescriptor = {
  ref: string;
  namespace: string;
  kind: PluginComponentKind;
  name: string;
  description: string;
  sourcePath: string | null;
  compatibility: 'supported' | 'unsupported' | 'invalid';
  config: Record<string, unknown>;
  requiredSecrets: string[];
};

export type NativePluginInspection = {
  format: NativePluginFormat;
  name: string;
  version: string;
  description: string;
  license: string | null;
  manifestPath: string;
  components: NativePluginComponentDescriptor[];
  diagnostics: PluginDiagnostic[];
  systemBehaviors?: SystemBehaviorPackage;
};
