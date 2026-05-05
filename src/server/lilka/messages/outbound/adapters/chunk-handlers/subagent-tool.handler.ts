import type { SubagentExecutorContract } from '@server/lilka/messages/domain/contracts/subagent-executor.contract';
import type { AgentSnapshot, ModelSnapshot } from '@server/lilka/messages/domain/dtos/messages.dto';
import { SUBAGENT_TOOL_NAMES } from '@server/lilka/messages/domain/dtos/messages.dto';
import type { ChunkHandler, StreamChunkInput, StreamState, StreamYield } from './chunk-handler.type';

interface SubagentToolCallChunk extends StreamChunkInput {
  type: 'tool-call';
  toolName: string;
  args?: {
    prompt?: string;
    systemPrompt?: string;
    objective?: string;
    suggestedTasks?: string[];
    leaderSystemPrompt?: string;
  };
  input?: SubagentToolCallChunk['args'];
}

const [SPAWN_SUBAGENT, SPAWN_SUBAGENT_TEAM] = SUBAGENT_TOOL_NAMES;

export class SubagentToolHandler implements ChunkHandler {
  constructor(
    private readonly subagentExecutor: SubagentExecutorContract,
    private readonly agent: AgentSnapshot,
    private readonly model: ModelSnapshot,
    private readonly abortSignal?: AbortSignal,
  ) {}

  async *handle(chunk: StreamChunkInput, state: StreamState): AsyncGenerator<StreamYield> {
    const c = chunk as SubagentToolCallChunk;
    const args = c.args ?? c.input ?? {};

    if (c.toolName === SPAWN_SUBAGENT) {
      const subStream = this.subagentExecutor.executeSubagentStream({
        parentAgent: this.agent,
        model: this.model,
        prompt: args.prompt ?? '',
        systemPrompt: args.systemPrompt ?? '',
        depth: 1,
        abortSignal: this.abortSignal,
      });
      let subResult = '';
      for await (const subEvent of subStream) {
        yield subEvent;
        if (subEvent.type === 'subagent-done') subResult = subEvent.result;
      }
      state.accumulatedText += `\n[Subagent result]: ${subResult}\n`;
    } else if (c.toolName === SPAWN_SUBAGENT_TEAM) {
      const teamStream = this.subagentExecutor.executeTeamStream({
        parentAgent: this.agent,
        model: this.model,
        objective: args.objective ?? '',
        suggestedTasks: args.suggestedTasks ?? [],
        leaderSystemPrompt: args.leaderSystemPrompt ?? '',
        depth: 1,
        abortSignal: this.abortSignal,
      });
      let teamResult = '';
      for await (const subEvent of teamStream) {
        yield subEvent;
        if (subEvent.type === 'subagent-done') teamResult = subEvent.result;
      }
      state.accumulatedText += `\n[Team result]: ${teamResult}\n`;
    }
  }
}
