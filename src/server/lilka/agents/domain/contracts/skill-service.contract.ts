import type { AgentEntity } from '../entities/agent.entity';

type AgentSkill = AgentEntity['skills'][number];

export abstract class SkillServiceContract {
  abstract findByIds(ids: string[]): Promise<AgentSkill[]>;
}
