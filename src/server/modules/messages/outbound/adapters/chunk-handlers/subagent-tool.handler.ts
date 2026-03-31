import type { SubagentExecutorService } from '../../../domain/services/subagent-executor.service';
import type { AgentEntity } from '../../../../agents/domain/entities/agent.entity';
import type { ModelEntity } from '../../../../models/domain/entities/model.entity';
import type { ChunkHandler, StreamState, StreamYield } from './chunk-handler.type';

export class SubagentToolHandler implements ChunkHandler {
  constructor(
    private readonly subagentExecutor: SubagentExecutorService,
    private readonly agent: AgentEntity,
    private readonly model: ModelEntity,
  ) {}

  async *handle(chunk: any, state: StreamState): AsyncGenerator<StreamYield> {
    const args = chunk.args ?? chunk.input;

    if (chunk.toolName === 'spawn_subagent') {
      const subStream = this.subagentExecutor.executeSubagentStream({
        parentAgent: this.agent,
        model: this.model,
        prompt: args.prompt,
        systemPrompt: args.systemPrompt,
        depth: 1,
      });
      let subResult = '';
      for await (const subEvent of subStream) {
        yield subEvent;
        if (subEvent.type === 'subagent-done') subResult = subEvent.result;
      }
      state.accumulatedText += `\n[Subagent result]: ${subResult}\n`;
    } else if (chunk.toolName === 'spawn_subagent_team') {
      const teamStream = this.subagentExecutor.executeTeamStream({
        parentAgent: this.agent,
        model: this.model,
        objective: args.objective,
        suggestedTasks: args.suggestedTasks,
        leaderSystemPrompt: args.leaderSystemPrompt,
        depth: 1,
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
