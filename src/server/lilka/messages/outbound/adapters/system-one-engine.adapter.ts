import { randomUUID } from 'node:crypto';
import type { ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import type { AgentDefaultResponse } from '@/server/shared/types/agent-default-response';
import type { AssistantGenerationResult, DomainToolSet, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { SystemOneSnapshotAdapter } from './system-one-snapshot.adapter';
import { SystemOneStateAdapter } from './system-one-state.adapter';
import { SystemOneToolInvocationAdapter } from './tool-invocation.adapter';
import { type ChoiceCandidate, type ChoiceRequest, TypeSafeChoiceCodec } from './typesafe-choice.codec';

type Observation = { toolCallId: string; toolName: string; ok: boolean; result?: unknown; error?: string };
type Choice = (request: ChoiceRequest, signal?: AbortSignal) => Promise<unknown>;
type RunInput = {
  model: string;
  systemPrompt?: string | null;
  instructionBlocks?: Parameters<SystemOneStateAdapter['compose']>[0]['instructionBlocks'];
  userMessages: string[];
  defaultResponses: AgentDefaultResponse[];
  resolveTools: () => Promise<DomainToolSet>;
  choice: Choice;
  invokeAgentTool?: (toolName: string, args: Record<string, unknown>, toolCallId: string) => Promise<unknown>;
  onToolLifecycle?: (event: ToolLifecycleEvent) => void | Promise<void>;
  signal?: AbortSignal;
  maxSteps?: number;
  workspaceRoot?: string;
};

/** Runs bounded choice/effect/observation turns without a generative model call. */
export class SystemOneEngineAdapter {
  private readonly codec = new TypeSafeChoiceCodec();
  private readonly states = new SystemOneStateAdapter();
  private readonly snapshots = new SystemOneSnapshotAdapter();
  private readonly tools = new SystemOneToolInvocationAdapter();

  async *run(input: RunInput): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const observations: Observation[] = [];
    const parts: MessageStreamChunk[] = [];
    const completedEffects = new Set<string>();
    const emit = (part: MessageStreamChunk) => {
      parts.push(part);
      return part;
    };
    const finish = (text: string, reason: string): AssistantGenerationResult => ({
      text,
      streamParts: parts,
      finishReason: reason,
      providerMetadata: { engine: 'system-one', observations },
    });

    for (let step = 0; step < (input.maxSteps ?? 12); step += 1) {
      if (input.signal?.aborted) return finish('', 'cancelled');
      const toolSet = await input.resolveTools();
      const snapshot = this.snapshots.build({ tools: toolSet, defaultResponses: input.defaultResponses, observations });
      const resultCandidates: ChoiceCandidate[] = observations
        .filter((observation) => observation.ok)
        .map((observation) => ({
          id: `result:${observation.toolCallId}`,
          description: `Return the result of ${observation.toolName} to the user`,
        }));
      const candidates = [
        ...snapshot.candidates.filter((candidate) => candidate.id !== 'blocked'),
        ...resultCandidates,
        { id: 'blocked', description: 'Stop because no authorized action can make progress' },
      ];
      const state = this.states.compose({
        systemPrompt: input.systemPrompt,
        instructionBlocks: input.instructionBlocks,
        userMessages: input.userMessages,
        observations: snapshot.observations,
      });
      const decision = this.codec.decodeNextAction(await input.choice(this.codec.encodeNextAction(state, candidates, input.model), input.signal), candidates);
      if (decision.id === 'blocked') return finish('', 'blocked');
      const action = snapshot.actions.get(decision.id);
      if (action?.type === 'default') {
        yield emit({ type: 'text-delta', text: action.text });
        yield emit({ type: 'finish', finishReason: 'stop' });
        return finish(action.text, 'stop');
      }
      if (decision.id.startsWith('result:')) {
        const result = observations.find((observation) => observation.toolCallId === decision.id.slice(7) && observation.ok);
        if (!result) throw new Error('SYSTEM_ONE_RESULT_NOT_FOUND');
        const text = this.renderResult(result.result);
        yield emit({ type: 'text-delta', text });
        yield emit({ type: 'finish', finishReason: 'stop' });
        return finish(text, 'stop');
      }
      if (action?.type !== 'tool') throw new Error('SYSTEM_ONE_ACTION_NOT_AVAILABLE');
      const tool = toolSet[action.toolName];
      if (!tool) throw new Error('SYSTEM_ONE_ACTION_NOT_AVAILABLE');
      const schema = await this.schemaOf(tool.inputSchema);
      const args = await this.chooseArguments(input, action.toolName, schema, observations);
      if (args === null) {
        yield emit({ type: 'closed-input-request', requestId: randomUUID(), version: 1, schema: schema as Record<string, unknown> });
        return finish('', 'waiting_input');
      }
      const fingerprint = JSON.stringify([action.toolName, args]);
      if (completedEffects.has(fingerprint)) return finish('', 'repeated_effect');
      const toolCallId = randomUUID();
      yield emit({ type: 'tool-call', toolCallId, toolName: action.toolName, input: args });
      try {
        const result =
          input.invokeAgentTool && !tool.execute
            ? await input.invokeAgentTool(action.toolName, args, toolCallId)
            : await this.tools.invoke({
                toolName: action.toolName,
                args,
                decisionSchema: schema,
                resolveLiveTools: input.resolveTools,
                signal: input.signal,
                toolCallId,
                emit: input.onToolLifecycle ?? (() => {}),
              });
        completedEffects.add(fingerprint);
        observations.push({ toolCallId, toolName: action.toolName, ok: true, result });
        yield emit({ type: 'tool-result', toolCallId, toolName: action.toolName, output: result });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        observations.push({ toolCallId, toolName: action.toolName, ok: false, error: message });
        yield emit({ type: 'tool-error', toolCallId, toolName: action.toolName, error: message });
        if (input.signal?.aborted) return finish('', 'cancelled');
      }
    }
    return finish('', 'step_limit');
  }

  private async chooseArguments(input: RunInput, toolName: string, schema: unknown, observations: Observation[]): Promise<Record<string, unknown> | null> {
    if (!schema || typeof schema !== 'object') return {};
    const shape = schema as { properties?: Record<string, { type?: string; enum?: unknown[]; const?: unknown; default?: unknown }>; required?: string[] };
    const args: Record<string, unknown> = {};
    for (const property of shape.required ?? []) {
      const field = shape.properties?.[property];
      if (!field) return null;
      const values =
        field.enum ??
        ('const' in field ? [field.const] : 'default' in field ? [field.default] : this.groundedValues(toolName, property, observations, input.workspaceRoot));
      if (!values?.length) return null;
      const candidates = values.slice(0, 255).map((value, index) => ({ id: `value:${index}`, description: String(value) }));
      const state = this.states.compose({
        systemPrompt: input.systemPrompt,
        instructionBlocks: input.instructionBlocks,
        userMessages: input.userMessages,
        observations,
      });
      const request = this.codec.encodeFollowUpChoice(state, 'argument', candidates, input.model, property);
      const selected = this.codec.decodeFollowUpChoice(await input.choice(request, input.signal), 'argument', candidates, property);
      args[property] = values[Number(selected.id.slice(6))];
    }
    return args;
  }

  private groundedValues(toolName: string, property: string, observations: Observation[], workspaceRoot?: string): string[] {
    if (property !== 'path') return [];
    if (toolName === 'file_list' || toolName === 'dir_list') return workspaceRoot ? [workspaceRoot] : [];
    if (toolName !== 'file_read') return [];
    const listed = observations
      .filter((item) => item.ok && ['file_list', 'dir_list'].includes(item.toolName))
      .flatMap((item) => (typeof item.result === 'string' ? (item.result.match(/\b[A-Za-z0-9._/-]+\.[A-Za-z0-9]{1,12}\b/g) ?? []) : []));
    return [...new Set(listed)].slice(0, 255);
  }

  private async schemaOf(schema: unknown): Promise<unknown> {
    if (schema && typeof schema === 'object' && 'jsonSchema' in schema) return (schema as { jsonSchema: unknown }).jsonSchema;
    return schema;
  }

  private renderResult(result: unknown): string {
    return typeof result === 'string' ? result : (JSON.stringify(result) ?? '');
  }
}
