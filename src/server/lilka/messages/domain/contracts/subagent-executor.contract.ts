import type { SubagentStreamEvent } from '../dtos/messages.dto';
import type { ExecuteSubagentParams, ExecuteTeamParams } from '../dtos/messages.dto';

export abstract class SubagentExecutorContract {
  abstract executeSubagentStream(params: ExecuteSubagentParams): AsyncGenerator<SubagentStreamEvent, string, unknown>;
  abstract executeTeamStream(params: ExecuteTeamParams): AsyncGenerator<SubagentStreamEvent, string, unknown>;
}
