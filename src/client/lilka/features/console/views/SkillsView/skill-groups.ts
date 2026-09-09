import { t as uiText } from '@/client/lilka/i18n';
import type { SkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';

export function effectiveSkillGroup(skill: Pick<SkillResponse, 'installationOrigin' | 'groupId' | 'group'>): { id: string; name: string } {
  if (skill.installationOrigin === 'system') return { id: 'system', name: uiText('components.system.c00416') };
  if (skill.groupId) return { id: `custom:${skill.groupId}`, name: skill.group?.name ?? uiText('components.group.dd18fd') };
  if (skill.installationOrigin === 'downloaded') return { id: 'downloaded', name: uiText('components.downloaded.cc8edd') };
  return { id: 'ungrouped', name: uiText('console.no.group.576edc') };
}
