import type { AgentEntity } from '../entities/agent.entity';

export abstract class SkillServiceContract {
  abstract findByIds(ids: string[]): Promise<AgentEntity[]>;
}
