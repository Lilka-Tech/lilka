import type { Result } from '@/server/shared/common/result.helper';

export abstract class AgentContract {
  abstract queryAgentById(id: string): Promise<Result<any>>;
}
