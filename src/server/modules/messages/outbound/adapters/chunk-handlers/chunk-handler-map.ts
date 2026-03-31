import type { SubagentExecutorService } from '../../../domain/services/subagent-executor.service';
import type { AgentEntity } from '../../../../agents/domain/entities/agent.entity';
import type { ModelEntity } from '../../../../models/domain/entities/model.entity';
import type { ChunkHandler } from './chunk-handler.type';
import { TextDeltaHandler } from './text-delta.handler';
import { ReasoningHandler } from './reasoning.handler';
import { StepHandler } from './step.handler';
import { ToolHandler } from './tool.handler';
import { SubagentToolHandler } from './subagent-tool.handler';
import { PassthroughHandler } from './passthrough.handler';
import { FinishHandler } from './finish.handler';

export function createChunkHandlerMap(
  subagentExecutor: SubagentExecutorService,
  agent: AgentEntity,
  model: ModelEntity,
  subagentToolNames: string[],
): Map<string, ChunkHandler> {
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
  map.set('error', new PassthroughHandler());
  map.set('finish', new FinishHandler(model));

  for (const name of subagentToolNames) {
    map.set(`tool-call:${name}`, subagentTool);
  }

  return map;
}
