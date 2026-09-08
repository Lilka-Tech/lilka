import type { SkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';

export function effectiveSkillGroup(skill: Pick<SkillResponse, 'installationOrigin' | 'groupId' | 'group'>): { id: string; name: string } {
  if (skill.installationOrigin === 'system') return { id: 'system', name: 'Sistema' };
  if (skill.groupId) return { id: `custom:${skill.groupId}`, name: skill.group?.name ?? 'Grupo' };
  if (skill.installationOrigin === 'downloaded') return { id: 'downloaded', name: 'Baixadas' };
  return { id: 'ungrouped', name: 'Sem grupo' };
}
