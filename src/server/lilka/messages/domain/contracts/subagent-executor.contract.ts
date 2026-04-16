import type { SubagentStreamEvent } from '../types/stream-events';
import type { ExecuteSubagentParams, ExecuteTeamParams } from '../types/subagent-executor.type';

export abstract class SubagentExecutorContract {
  abstract executeSubagentStream(params: ExecuteSubagentParams): AsyncGenerator<SubagentStreamEvent, string, unknown>;

  abstract executeTeamStream(params: ExecuteTeamParams): AsyncGenerator<SubagentStreamEvent, string, unknown>;
}
