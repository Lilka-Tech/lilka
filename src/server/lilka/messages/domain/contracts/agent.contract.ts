import type { Result } from '@/server/shared/types/result-helper.type';
import type { AgentSnapshot } from '../types/agent-snapshot.type';

export abstract class AgentContract {
  abstract queryAgentById(id: string): Promise<Result<AgentSnapshot>>;
}
