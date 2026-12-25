import { z } from 'zod';
import type { SkillEntity } from '../../domain/entities/skill.entity';
import type { SkillFileEntity } from '../../domain/entities/skill-file.entity';
import type { SkillGroupEntity } from '../../domain/entities/skill-group.entity';
import type { SkillWithFiles } from '../../domain/repositories/skill.repository';
import type { SkillGroupWithSkills } from '../../domain/repositories/skill-group.repository';
import {
  ExecuteSkillCatalogScriptOutputSchema,
  InstallCatalogSkillOutputSchema,
  ReadSkillCatalogOutputSchema,
  SearchSkillCatalogOutputSchema,
} from '../../domain/types/skill-catalog.types';

type SkillFileView = Pick<SkillFileEntity, 'path' | 'content'> & { id: string };

export const SkillFileResponseSchema = z.object({
  id: z.uuid(),
  path: z.string(),
  content: z.string(),
});

export const SkillGroupRefSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    icon: z.string().nullable(),
  })
  .nullable()
  .optional();

export const SkillResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  files: SkillFileResponseSchema.array().optional(),
  installationOrigin: z.enum(['system', 'downloaded', 'local']).default('local'),
  groupId: z.string().nullable().optional(),
  group: SkillGroupRefSchema,
  originCapabilityId: z.uuid().nullable().optional(),
  originProjectId: z.uuid().nullable().optional(),
  projectId: z.uuid().nullable(),
  scope: z.enum(['global', 'project']),
  editable: z.boolean(),
  sourceType: z.enum(['system', 'marketplace', 'plugin', 'local']),
  clonedFrom: z
    .object({
      skillId: z.uuid(),
      version: z.string().nullable(),
      clonedAt: z.string().datetime(),
    })
    .nullable(),
  metadataProjected: z.boolean().optional(),
  scopeTier: z.string().nullable().optional(),
  subprojectPath: z.string().nullable().optional(),
  fileCount: z.number().int().nonnegative(),
});

export const SkillListResponseSchema = SkillResponseSchema.array();

export const OnlineSkillResponseSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  repo: z.string(),
});

export const OnlineSkillListResponseSchema = OnlineSkillResponseSchema.array();
export const InstallSkillResponseSchema = z.object({ success: z.boolean() });
export const DeleteSkillResponseSchema = z.object({
  success: z.boolean(),
  affected: z.number().int().nonnegative(),
  detachedBindings: z.number().int().nonnegative().default(0),
});
export const SkillUsageResponseSchema = z.discriminatedUnion('consumerType', [
  z.object({
    consumerType: z.literal('agent'),
    consumerId: z.uuid(),
    consumerName: z.string(),
    projectId: z.uuid().nullable(),
    agentId: z.uuid(),
    agentName: z.string(),
  }),
  z.object({
    consumerType: z.literal('agency'),
    consumerId: z.uuid(),
    consumerName: z.string(),
    projectId: z.uuid().nullable(),
    viaAgentIds: z.array(z.uuid()),
  }),
]);
export const DeleteSkillFileResponseSchema = z.object({ success: z.boolean() });
export const SearchSkillCatalogOutput = SearchSkillCatalogOutputSchema;
export const ReadSkillCatalogOutput = ReadSkillCatalogOutputSchema;
export const InstallCatalogSkillOutput = InstallCatalogSkillOutputSchema;
export const ExecuteSkillCatalogScriptOutput = ExecuteSkillCatalogScriptOutputSchema;

export const SkillRefSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
});

export const SkillGroupResponseSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  skills: SkillRefSchema.array(),
});

export const SkillGroupListResponseSchema = SkillGroupResponseSchema.array();

export type SkillResponse = z.infer<typeof SkillResponseSchema>;
export type SkillFileResponse = z.infer<typeof SkillFileResponseSchema>;
export type SkillGroupResponse = z.infer<typeof SkillGroupResponseSchema>;
export type DeleteSkillResponse = z.infer<typeof DeleteSkillResponseSchema>;

export function toSkillFileResponse(entity: SkillFileView): SkillFileResponse {
  return {
    id: entity.id,
    path: entity.path,
    content: entity.content,
  };
}

export function toSkillFileListResponse(entities: SkillFileView[]): SkillFileResponse[] {
  return entities.map((entity) => toSkillFileResponse(entity));
}

export function toSkillResponse(entity: SkillEntity | SkillWithFiles): SkillResponse {
  const files = 'files' in entity ? entity.files : undefined;
  return {
    id: entity.id,
    name: entity.name,
    description: entity.description,
    files: files ? files.map((file) => toSkillFileResponse(file)) : undefined,
    installationOrigin: entity.installationOrigin ?? 'local',
    originProjectId: entity.originProjectId ?? null,
    originCapabilityId: entity.originCapabilityId ?? null,
    projectId: entity.originProjectId ?? null,
    scope: entity.originProjectId ? 'project' : 'global',
    editable: Boolean(entity.originProjectId) && !entity.originCapabilityId,
    sourceType: entity.originCapabilityId
      ? 'plugin'
      : entity.installationOrigin === 'downloaded'
        ? 'marketplace'
        : entity.installationOrigin === 'system'
          ? 'system'
          : 'local',
    clonedFrom:
      entity.clonedFromSkillId && entity.clonedAt
        ? { skillId: entity.clonedFromSkillId, version: entity.clonedFromVersion ?? null, clonedAt: entity.clonedAt.toISOString() }
        : null,
    fileCount: files?.length ?? 0,
    groupId: entity.groupId ?? null,
    group: entity.group
      ? {
          id: entity.group.id,
          name: entity.group.name,
          description: entity.group.description ?? null,
          icon: entity.group.icon ?? null,
        }
      : null,
  };
}

export function toSkillListResponse(entities: Array<SkillEntity | SkillWithFiles>): SkillResponse[] {
  return entities.map((entity) => toSkillResponse(entity));
}

export function toSkillGroupResponse(entity: SkillGroupEntity | SkillGroupWithSkills): SkillGroupResponse {
  const skills = 'skills' in entity ? entity.skills : [];
  return {
    id: entity.id,
    name: entity.name,
    description: entity.description ?? null,
    icon: entity.icon ?? null,
    skills: (skills ?? []).map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
    })),
  };
}

export function toSkillGroupListResponse(entities: Array<SkillGroupEntity | SkillGroupWithSkills>): SkillGroupResponse[] {
  return entities.map((entity) => toSkillGroupResponse(entity));
}

export const SkillToolInputSchema = z.object({ skillId: z.string().min(1) });
export const SkillToolResponseSchema = z.object({
  exists: z.boolean(),
  slug: z.string(),
  rawYaml: z.string().nullable(),
});
export const SaveSkillToolInputSchema = z.object({ skillId: z.string().min(1), rawYaml: z.string().min(1) });
export const SkillEnvDriftResponseSchema = z.object({
  hasEnvExample: z.boolean(),
  envFileExists: z.boolean(),
  requiredKeys: z.array(z.string()),
  missingKeys: z.array(z.string()),
});
export const SkillToolAdapterResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  skillId: z.string().nullable(),
  skillName: z.string(),
  script: z.string().nullable(),
  runner: z.string(),
  kind: z.enum(['skill_script', 'smart']),
  scope: z.enum(['subproject', 'project', 'user']),
  projectId: z.string().nullable(),
  subprojectPath: z.string().nullable(),
  relativePath: z.string(),
  tags: z.array(z.string()),
  requiresApproval: z.boolean(),
  rawYaml: z.string(),
});
export const SkillToolAdapterListResponseSchema = z.array(SkillToolAdapterResponseSchema);
export type SkillToolAdapterResponse = z.infer<typeof SkillToolAdapterResponseSchema>;
export type SaveSkillToolInput = z.infer<typeof SaveSkillToolInputSchema>;
