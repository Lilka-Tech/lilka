import type { Result } from '@/server/shared/helpers/result.helper';

export abstract class AgentContract {
  abstract queryAgentById(id: string): Promise<Result<any>>;
}
