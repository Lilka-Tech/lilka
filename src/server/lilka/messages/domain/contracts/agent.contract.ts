import type { Result } from '@/server/shared/types/result-helper.type';
import type { AgentSnapshot } from '../dtos/messages.dto';

export abstract class AgentContract {
  abstract queryAgentById(id: string): Promise<Result<AgentSnapshot>>;
}
