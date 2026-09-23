import { randomUUID } from 'node:crypto';
import type { ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import type { AgentDefaultResponse } from '@/server/shared/types/agent-default-response';
import type { AssistantGenerationResult, DomainToolSet, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { SystemOneSnapshotAdapter } from './system-one-snapshot.adapter';
import { SystemOneStateAdapter } from './system-one-state.adapter';
import { SystemOneToolInvocationAdapter } from './tool-invocation.adapter';
import { type ChoiceCandidate, type ChoiceRequest, TypeSafeChoiceCodec } from './typesafe-choice.codec';

export type SystemOneObservation = { toolCallId: string; toolName: string; ok: boolean; result?: unknown; error?: string };
export type SystemOnePendingInput = {
  requestId: string;
  toolCallId: string;
  toolName: string;
  schema: Record<string, unknown>;
  observations: SystemOneObservation[];
  completedEffectFingerprints: string[];
};
export type SystemOneResumeState = SystemOnePendingInput & { values: Record<string, unknown> };
type Choice = (request: ChoiceRequest, signal?: AbortSignal) => Promise<unknown>;
export type RunInput = {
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
  onInputRequest?: (pending: SystemOnePendingInput) => Promise<{ version: number }>;
  awaitInput?: (pending: SystemOnePendingInput) => Promise<Record<string, unknown>>;
  resume?: SystemOneResumeState;
};

/** Runs bounded choice/effect/observation turns without a generative model call. */
export class SystemOneEngineAdapter {
  private readonly codec = new TypeSafeChoiceCodec();
  private readonly states = new SystemOneStateAdapter();
  private readonly snapshots = new SystemOneSnapshotAdapter();
  private readonly tools = new SystemOneToolInvocationAdapter();

  async *run(input: RunInput): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const observations: SystemOneObservation[] = [...(input.resume?.observations ?? [])];
    const parts: MessageStreamChunk[] = [];
    const completedEffects = new Set(input.resume?.completedEffectFingerprints ?? []);
    let pending = input.resume;
    const emit = (part: MessageStreamChunk) => {
      parts.push(part);
      return part;
    };
    const finish = (text: string, reason: string, terminal?: Record<string, unknown>): AssistantGenerationResult => ({
      text,
      streamParts: parts,
      finishReason: reason,
      providerMetadata: { engine: 'system-one', observations, completedEffectFingerprints: [...completedEffects], ...(terminal ? { terminal } : {}) },
    });

    for (let step = 0; step < (input.maxSteps ?? 12); step += 1) {
      if (input.signal?.aborted) return finish('', 'cancelled');
      const toolSet = await input.resolveTools();
      let toolName: string;
      let schema: unknown;
      let args: Record<string, unknown> | null;
      let toolCallId: string;
      if (pending) {
        ({ toolName, schema, toolCallId } = pending);
        args = pending.values;
        pending = undefined;
      } else {
        const snapshot = this.snapshots.build({ tools: toolSet, defaultResponses: input.defaultResponses, observations });
        const resultCandidates: ChoiceCandidate[] = observations
          .filter((observation) => observation.ok)
          .slice(-16)
          .map((observation) => ({ id: `result:${observation.toolCallId}`, description: `Return the result of ${observation.toolName} to the user` }));
        const candidates = [
          ...snapshot.candidates.filter((candidate) => candidate.id !== 'blocked').slice(0, 254 - resultCandidates.length),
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
        if (decision.id === 'blocked') {
          const text = 'Não foi possível atender ao pedido com as Tools disponíveis.';
          yield emit({ type: 'text-delta', text });
          yield emit({ type: 'finish', finishReason: 'blocked' });
          return finish(text, 'blocked', { source: 'blocked' });
        }
        const action = snapshot.actions.get(decision.id);
        if (action?.type === 'default') {
          yield emit({ type: 'text-delta', text: action.text });
          yield emit({ type: 'finish', finishReason: 'stop' });
          return finish(action.text, 'stop', { source: 'agent_default_response', responseId: action.responseId });
        }
        if (decision.id.startsWith('result:')) {
          const result = observations.find((observation) => observation.toolCallId === decision.id.slice(7) && observation.ok);
          if (!result) throw new Error('SYSTEM_ONE_RESULT_NOT_FOUND');
          const text = this.renderResult(result.result);
          yield emit({ type: 'text-delta', text });
          yield emit({ type: 'finish', finishReason: 'stop' });
          return finish(text, 'stop', { source: 'tool_result', toolCallId: result.toolCallId });
        }
        if (action?.type !== 'tool') throw new Error('SYSTEM_ONE_ACTION_NOT_AVAILABLE');
        toolName = action.toolName;
        const tool = toolSet[toolName];
        if (!tool) throw new Error('SYSTEM_ONE_ACTION_NOT_AVAILABLE');
        schema = await this.schemaOf(tool.inputSchema);
        args = await this.chooseArguments(input, toolName, schema, observations);
        toolCallId = randomUUID();
        if (args === null) {
          const requestId = randomUUID();
          const checkpoint: SystemOnePendingInput = {
            requestId,
            toolCallId,
            toolName,
            schema: schema as Record<string, unknown>,
            observations,
            completedEffectFingerprints: [...completedEffects],
          };
          const saved = await input.onInputRequest?.(checkpoint);
          yield emit({ type: 'closed-input-request', requestId, version: saved?.version ?? 1, schema: checkpoint.schema });
          if (!input.awaitInput) return finish('', 'waiting_input');
          args = await input.awaitInput(checkpoint);
        }
      }
      const fingerprint = JSON.stringify([toolName, args]);
      if (completedEffects.has(fingerprint)) return finish('', 'repeated_effect');
      yield emit({ type: 'tool-call', toolCallId, toolName, input: args });
      try {
        const selectedArgs = args;
        const agentToolInvoker = input.invokeAgentTool;
        const result = await this.tools.invoke({
          toolName,
          args,
          decisionSchema: schema,
          resolveLiveTools: input.resolveTools,
          signal: input.signal,
          toolCallId,
          emit: input.onToolLifecycle ?? (() => {}),
          ...(agentToolInvoker && !toolSet[toolName]?.execute ? { delegate: () => agentToolInvoker(toolName, selectedArgs, toolCallId) } : {}),
        });
        completedEffects.add(fingerprint);
        observations.push({ toolCallId, toolName, ok: true, result });
        yield emit({ type: 'tool-result', toolCallId, toolName, output: result });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        observations.push({ toolCallId, toolName, ok: false, error: message });
        yield emit({ type: 'tool-error', toolCallId, toolName, error: message });
        if (input.signal?.aborted) return finish('', 'cancelled');
      }
    }
    return finish('', 'step_limit');
  }

  private async chooseArguments(
    input: RunInput,
    toolName: string,
    schema: unknown,
    observations: SystemOneObservation[],
  ): Promise<Record<string, unknown> | null> {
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

  private groundedValues(toolName: string, property: string, observations: SystemOneObservation[], workspaceRoot?: string): string[] {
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
