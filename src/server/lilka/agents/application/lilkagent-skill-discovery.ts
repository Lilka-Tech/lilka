import { createHash } from 'node:crypto';
import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { LILKA_HARNESS_ENGINEER_SKILL_NAME, LILKA_SPECIALIST_SKILL_NAMES } from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { GLOBAL_LILKAGENT_PROMPT, LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import type { AgentEntity } from '../domain/entities/agent.entity';
import { DEFAULT_SYSTEM_PROMPT } from '../outbound/seed/agent-system.prompts';

// Integrity of the complete v16 project and v10 global templates. A retained
// version comment alone is not sufficient to identify an unedited prompt.
const previousPromptIntegrity = {
  project: 'sha256-pScVPHqK8Q4Ab280HW3ExesT2ARXSdRxs4UijCZ4p60=',
  global: 'sha256-i59IFGZlCaRQNk3ZGId2QfCXpMDBTm0L6rVDMq2Cu+I=',
};

export function isPreviousManagedPrompt(prompt: string, scope: keyof typeof previousPromptIntegrity): boolean {
  const digest = createHash('sha256').update(prompt.trim().replaceAll('\r\n', '\n')).digest('base64');
  return `sha256-${digest}` === previousPromptIntegrity[scope];
}

export function isSystemTemplate(skill: SkillEntity): boolean {
  return skill.installationOrigin === 'system' && !skill.originProjectId && !skill.originCapabilityId && !skill.clonedFromSkillId;
}

/** A retained version comment or a project copy of the harness is not a managed binding. */
export function lilkagentSpecialistNames(agent: AgentEntity, attached: SkillEntity[]): readonly string[] {
  if (agent.name?.toLowerCase() !== LILKAGENT_NAME) return [];
  if (!attached.some((skill) => skill.name === LILKA_HARNESS_ENGINEER_SKILL_NAME && isSystemTemplate(skill))) return [];
  const prompt = agent.systemPrompt?.trim().replaceAll('\r\n', '\n') ?? '';
  const current = agent.scopeProjectId ? DEFAULT_SYSTEM_PROMPT : GLOBAL_LILKAGENT_PROMPT;
  return prompt === current || isPreviousManagedPrompt(prompt, agent.scopeProjectId ? 'project' : 'global') ? LILKA_SPECIALIST_SKILL_NAMES : [];
}
