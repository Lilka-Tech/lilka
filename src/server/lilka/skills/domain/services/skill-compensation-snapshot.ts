import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { SkillEntity } from '../entities/skill.entity';

export type SkillCompensationSnapshot = {
  skillId: string;
  projectId: string;
  name: string;
  description: string;
  promptTemplate: string | null;
  groupId: string | null;
  installationOrigin: 'system' | 'downloaded' | 'local';
  clonedFromSkillId: string | null;
  clonedFromVersion: string | null;
  clonedAt: string | null;
  files: Array<{ path: string; content: string }>;
  provenance: string | null;
  permissions: Array<{ id: string; agentId: string; kind: string }>;
};

export async function captureSkillCompensationSnapshot(manager: EntityManager, skillId: string, projectId: string): Promise<SkillCompensationSnapshot | null> {
  const skill = await manager.findOne(SkillEntity, { where: { id: skillId }, relations: ['files'] });
  if (!skill) return null;
  if (skill.originProjectId !== projectId || skill.originCapabilityId) throw new BadRequestException('Skill does not belong to compensation project');
  const [table] = await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='skill_learning_sources'");
  const [binding] = table ? await manager.query('SELECT payload FROM skill_learning_sources WHERE skill_id=?', [skillId]) : [];
  const permissions = manager.connection.hasMetadata(ToolCallPermissionEntity)
    ? await manager.findBy(ToolCallPermissionEntity, { skillId: skillId as never })
    : [];
  return {
    skillId,
    projectId,
    name: skill.name,
    description: skill.description,
    promptTemplate: skill.promptTemplate ?? null,
    groupId: skill.groupId ?? null,
    installationOrigin: skill.installationOrigin,
    clonedFromSkillId: skill.clonedFromSkillId ?? null,
    clonedFromVersion: skill.clonedFromVersion ?? null,
    clonedAt: skill.clonedAt?.toISOString() ?? null,
    files: (skill.files ?? []).map(({ path, content }) => ({ path, content })).sort((a, b) => a.path.localeCompare(b.path)),
    provenance: binding?.payload ?? null,
    permissions: permissions.map(({ id, agentId, kind }) => ({ id, agentId, kind })).sort((a, b) => a.id.localeCompare(b.id)),
  };
}
