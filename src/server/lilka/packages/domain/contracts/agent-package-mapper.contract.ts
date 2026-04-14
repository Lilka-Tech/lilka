import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { PackageAgent } from '../types/package.types';

export abstract class AgentPackageMapperContract {
  abstract toPackageAgent(agent: AgentEntity): PackageAgent;
}
