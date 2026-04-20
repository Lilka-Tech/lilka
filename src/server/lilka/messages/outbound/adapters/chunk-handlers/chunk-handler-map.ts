import { Injectable } from '@nestjs/common';
import type { AgentEntity } from '@server/lilka/agents/domain/entities/agent.entity';
import type { SubagentExecutorContract } from '@server/lilka/messages/domain/contracts/subagent-executor.contract';
import type { ModelEntity } from '@server/lilka/models/domain/entities/model.entity';
import type { ChunkHandler } from './chunk-handler.type';
import { ErrorChunkHandler } from './error.handler';
import { PassthroughHandler } from './passthrough.handler';
import { ReasoningHandler } from './reasoning.handler';
import { StepHandler } from './step.handler';
import { SubagentToolHandler } from './subagent-tool.handler';
import { TextDeltaHandler } from './text-delta.handler';
import { ToolHandler } from './tool.handler';

@Injectable()
export class ChunkHandlerMapFactory {
  createMap(subagentExecutor: SubagentExecutorContract, agent: AgentEntity, model: ModelEntity, subagentToolNames: string[]): Map<string, ChunkHandler> {
    const reasoning = new ReasoningHandler();
    const step = new StepHandler();
    const subagentTool = new SubagentToolHandler(subagentExecutor, agent, model);

    const map = new Map<string, ChunkHandler>();
    map.set('text-delta', new TextDeltaHandler());
    map.set('reasoning-delta', reasoning);
    map.set('reasoning-start', reasoning);
    map.set('reasoning-end', reasoning);
    map.set('start-step', step);
    map.set('finish-step', step);
    map.set('tool-call', new ToolHandler());
    map.set('tool-result', new ToolHandler());
    map.set('error', new ErrorChunkHandler());
    map.set('finish', new PassthroughHandler());

    for (const name of subagentToolNames) {
      map.set(`tool-call:${name}`, subagentTool);
    }

    return map;
  }
}
