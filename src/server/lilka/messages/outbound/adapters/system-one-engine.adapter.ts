import { randomUUID } from 'node:crypto';
import type { ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import type { AgentDefaultResponse } from '@/server/shared/types/agent-default-response';
import type { AssistantGenerationResult, DomainToolSet, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { SystemOneObservation, SystemOnePendingInput, SystemOneResumeState } from '../../domain/types/system-one-resume.types';
import { SystemOneSnapshotAdapter } from './system-one-snapshot.adapter';
import { SystemOneStateAdapter } from './system-one-state.adapter';
import { SystemOneToolInvocationAdapter } from './tool-invocation.adapter';
import { type ChoiceCandidate, type ChoiceRequest, TypeSafeChoiceCodec } from './typesafe-choice.codec';

export type { SystemOneObservation, SystemOnePendingInput, SystemOneResumeState } from '../../domain/types/system-one-resume.types';

type TerminalStep = { text: string; reason: string; metadata: Record<string, unknown>; parts: MessageStreamChunk[] };
type SelectedStep =
  | { kind: 'terminal'; terminal: TerminalStep }
  | { kind: 'input'; checkpoint: SystemOnePendingInput }
  | { kind: 'tool'; toolName: string; schema: unknown; args: Record<string, unknown>; toolCallId: string };
type StepOutcome = { kind: 'terminal'; terminal: TerminalStep } | { kind: 'finished'; reason: string } | { kind: 'continue' };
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
      const result = yield* this.executeStep(input, toolSet, observations, completedEffects, pending, emit);
      pending = undefined;
      if (result.kind === 'terminal') return finish(result.terminal.text, result.terminal.reason, result.terminal.metadata);
      if (result.kind === 'finished') return finish('', result.reason);
    }
    return finish('', 'step_limit');
  }

  private async *executeStep(
    input: RunInput,
    toolSet: DomainToolSet,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    pending: SystemOneResumeState | undefined,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ): AsyncGenerator<MessageStreamChunk, StepOutcome, unknown> {
    const selection = await this.selectStep(input, toolSet, observations, completedEffects, pending);
    if (selection.kind === 'terminal') {
      for (const part of selection.terminal.parts) yield emit(part);
      return { kind: 'terminal', terminal: selection.terminal };
    }
    const { toolName, schema, toolCallId } = selection.kind === 'input' ? selection.checkpoint : selection;
    let args: Record<string, unknown>;
    if (selection.kind === 'input') {
      const saved = await input.onInputRequest?.(selection.checkpoint);
      yield emit({
        type: 'closed-input-request',
        requestId: selection.checkpoint.requestId,
        version: saved?.version ?? 1,
        schema: selection.checkpoint.schema,
      });
      if (!input.awaitInput) return { kind: 'finished', reason: 'waiting_input' };
      args = await input.awaitInput(selection.checkpoint);
    } else args = selection.args;
    const fingerprint = JSON.stringify([toolName, args]);
    if (completedEffects.has(fingerprint)) return { kind: 'finished', reason: 'repeated_effect' };
    yield emit({ type: 'tool-call', toolCallId, toolName, input: args });
    const outcome = await this.invokeSelected(input, toolSet, { toolName, args, schema, toolCallId, fingerprint }, observations, completedEffects);
    yield emit(outcome);
    if (outcome.type === 'tool-error' && input.signal?.aborted) return { kind: 'finished', reason: 'cancelled' };
    return { kind: 'continue' };
  }

  private async selectStep(
    input: RunInput,
    toolSet: DomainToolSet,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    pending?: SystemOneResumeState,
  ): Promise<SelectedStep> {
    if (pending) return { kind: 'tool', toolName: pending.toolName, schema: pending.schema, toolCallId: pending.toolCallId, args: pending.values };
    const { snapshot, decision } = await this.chooseDecision(input, toolSet, observations);
    const action = snapshot.actions.get(decision.id);
    const terminal = this.terminalDecision(decision.id, action, observations);
    if (terminal) return { kind: 'terminal', terminal };
    if (action?.type !== 'tool') throw new Error('SYSTEM_ONE_ACTION_NOT_AVAILABLE');
    const toolName = action.toolName;
    const tool = toolSet[toolName];
    if (!tool) throw new Error('SYSTEM_ONE_ACTION_NOT_AVAILABLE');
    const schema = await this.schemaOf(tool.inputSchema);
    const args = await this.chooseArguments(input, toolName, schema, observations);
    const toolCallId = randomUUID();
    if (args !== null) return { kind: 'tool', toolName, schema, args, toolCallId };
    return {
      kind: 'input',
      checkpoint: {
        requestId: randomUUID(),
        toolCallId,
        toolName,
        schema: schema as Record<string, unknown>,
        observations,
        completedEffectFingerprints: [...completedEffects],
      },
    };
  }

  private async invokeSelected(
    input: RunInput,
    toolSet: DomainToolSet,
    selected: { toolName: string; args: Record<string, unknown>; schema: unknown; toolCallId: string; fingerprint: string },
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
  ): Promise<MessageStreamChunk> {
    const { toolName, args, schema, toolCallId, fingerprint } = selected;
    try {
      const agentToolInvoker = input.invokeAgentTool;
      const result = await this.tools.invoke({
        toolName,
        args,
        decisionSchema: schema,
        resolveLiveTools: input.resolveTools,
        signal: input.signal,
        toolCallId,
        emit: input.onToolLifecycle ?? (() => {}),
        ...(agentToolInvoker && !toolSet[toolName]?.execute ? { delegate: () => agentToolInvoker(toolName, args, toolCallId) } : {}),
      });
      completedEffects.add(fingerprint);
      observations.push({ toolCallId, toolName, ok: true, result });
      return { type: 'tool-result', toolCallId, toolName, output: result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      observations.push({ toolCallId, toolName, ok: false, error: message });
      return { type: 'tool-error', toolCallId, toolName, error: message };
    }
  }

  private terminalDecision(
    decisionId: string,
    action: { type: string; text?: string; responseId?: string } | undefined,
    observations: SystemOneObservation[],
  ): { text: string; reason: string; metadata: Record<string, unknown>; parts: MessageStreamChunk[] } | null {
    if (decisionId === 'blocked') {
      const text = 'Não foi possível atender ao pedido com as Tools disponíveis.';
      return {
        text,
        reason: 'blocked',
        metadata: { source: 'blocked' },
        parts: [
          { type: 'text-delta', text },
          { type: 'finish', finishReason: 'blocked' },
        ],
      };
    }
    if (action?.type === 'default') {
      const text = action.text ?? '';
      return {
        text,
        reason: 'stop',
        metadata: { source: 'agent_default_response', responseId: action.responseId },
        parts: [
          { type: 'text-delta', text },
          { type: 'finish', finishReason: 'stop' },
        ],
      };
    }
    if (!decisionId.startsWith('result:')) return null;
    const result = observations.find((observation) => observation.toolCallId === decisionId.slice(7) && observation.ok);
    if (!result) throw new Error('SYSTEM_ONE_RESULT_NOT_FOUND');
    const text = this.renderResult(result.result);
    return {
      text,
      reason: 'stop',
      metadata: { source: 'tool_result', toolCallId: result.toolCallId },
      parts: [
        { type: 'text-delta', text },
        { type: 'finish', finishReason: 'stop' },
      ],
    };
  }

  private async chooseDecision(input: RunInput, toolSet: DomainToolSet, observations: SystemOneObservation[]) {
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
    return { snapshot, decision };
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

  private schemaOf(schema: unknown): unknown {
    if (schema && typeof schema === 'object' && 'jsonSchema' in schema) return (schema as { jsonSchema: unknown }).jsonSchema;
    return schema;
  }

  private renderResult(result: unknown): string {
    return typeof result === 'string' ? result : (JSON.stringify(result) ?? '');
  }
}
