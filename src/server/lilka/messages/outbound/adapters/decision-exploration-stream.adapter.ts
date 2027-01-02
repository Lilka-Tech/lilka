import { Injectable } from '@nestjs/common';
import { ExplorationRunnerService } from '@/server/lilka/exploration/application/services/exploration-runner.service';
import type { ExplorationDossier, ExplorationRequest, ExplorationStreamEvent } from '@/server/shared/types/decision-exploration';
import type { AssistantGenerationResult, MessageStreamChunk, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import { type DecisionExplorationStreamInput, DecisionExplorationStreamPort } from '../../domain/contracts/decision-exploration-stream.port';

function formatDecisionReasoning(event: Extract<ExplorationStreamEvent, { type: 'exploration-decision' }>): string {
  const conf = event.confidence !== undefined ? `, conf=${(event.confidence * 100).toFixed(0)}%` : '';
  const stop = event.stopProbability !== undefined ? `, stop=${(event.stopProbability * 100).toFixed(0)}%` : '';
  return `Step ${event.step}: ${event.toolId} (beam=${event.beamSize}${conf}${stop}).\n`;
}

function mapProbeResultEvent(
  event: Extract<ExplorationStreamEvent, { type: 'exploration-probe-result' }>,
  occurredAt: string,
): { readonly part: StoredStreamPart; readonly chunk: MessageStreamChunk } {
  const output = event.ok
    ? { ok: true, evidenceId: event.evidenceId, summary: event.summary, durationMs: event.durationMs }
    : { ok: false, error: event.error ?? event.summary, durationMs: event.durationMs };
  const base = { type: 'tool-result' as const, toolCallId: event.probeId, toolName: event.toolId, output };
  return { part: base, chunk: { ...base, occurredAt } };
}

function mapExplorationEvent(event: ExplorationStreamEvent, occurredAt: string): { readonly part?: StoredStreamPart; readonly chunk?: MessageStreamChunk } {
  if (event.type === 'exploration-probe-start') {
    const base = { type: 'tool-call' as const, toolCallId: event.probeId, toolName: event.toolId, input: event.arguments };
    return { part: base, chunk: { ...base, occurredAt } };
  }
  if (event.type === 'exploration-probe-result') return mapProbeResultEvent(event, occurredAt);

  let text: string | null = null;
  if (event.type === 'exploration-started') {
    text = `System 1 exploration started with ${event.model.provider}/${event.model.name} (packs: ${event.packs.join(', ') || 'none'}).\n`;
  } else if (event.type === 'exploration-catalog-ready') {
    text = `Catalogs ready: ${event.catalogKeys.join(', ') || 'none'}.\n`;
  } else if (event.type === 'exploration-decision') {
    text = formatDecisionReasoning(event);
  }
  return text ? { part: { type: 'reasoning', text }, chunk: { type: 'reasoning-delta', text, occurredAt } } : {};
}

function pickDefined(entries: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined));
}

function buildOptionalBudget(maxSteps: number | undefined, stopConfidenceThreshold: number | undefined): ExplorationRequest['budget'] {
  const fields = pickDefined({ maxSteps, stopConfidenceThreshold });
  return Object.keys(fields).length > 0 ? (fields as ExplorationRequest['budget']) : undefined;
}

function resolveEffectiveDomains(input: DecisionExplorationStreamInput): ExplorationRequest['domains'] {
  const rawDomains = input.domains ?? input.agent.explorationConfig?.enabledDomains;
  return rawDomains ? [...rawDomains] : undefined;
}

function resolveAgentConfigBudget(input: DecisionExplorationStreamInput): ExplorationRequest['budget'] {
  const cfg = input.agent.explorationConfig;
  return buildOptionalBudget(input.maxSteps ?? cfg?.maxSteps, cfg?.stopConfidenceThreshold);
}

function resolveRunnerRequest(input: DecisionExplorationStreamInput): {
  readonly request: ExplorationRequest;
  readonly callInput: Record<string, unknown>;
} {
  const cfg = input.agent.explorationConfig;
  const domains = resolveEffectiveDomains(input);
  const beamWidth = input.beamWidth ?? cfg?.beamWidth ?? 3;
  const selectionStrategy = cfg?.selectionStrategy ?? 'choice';
  const objective = input.objective.trim() || 'Explore the workspace and report key evidence.';
  const focus = input.agent.systemPrompt?.trim() || undefined;
  const budget = resolveAgentConfigBudget(input);

  return {
    request: {
      objective,
      ...(focus ? { focus } : {}),
      beamWidth,
      selectionStrategy,
      outputFormat: 'markdown',
      ...(pickDefined({ domains, hints: input.hints, budget }) as Partial<ExplorationRequest>),
    },
    callInput: pickDefined({ objective, domains, beamWidth, selectionStrategy }),
  };
}

function buildDossierPayload(dossier: ExplorationDossier) {
  const boundedEvidence = dossier.evidence.slice(0, 24).map((item) => ({ ...item, excerpt: item.excerpt.slice(0, 2_000) }));
  const boundedTrace = dossier.trace.slice(0, 64);
  const shared = {
    status: dossier.status,
    stopReason: dossier.stopReason,
    objective: dossier.objective,
    model: dossier.model,
    metrics: dossier.metrics,
    findings: dossier.findings,
    evidence: boundedEvidence,
    entityPoolStats: dossier.entityPoolStats,
    trace: boundedTrace,
  };
  return {
    structured: { ...shared, markdown: dossier.markdown },
    providerMetadata: { decisionExploration: shared },
  };
}

function buildFinalDossierChunks(
  dossier: ExplorationDossier,
  callInput: Record<string, unknown>,
  streamParts: StoredStreamPart[],
): {
  readonly chunks: MessageStreamChunk[];
  readonly text: string;
  readonly finishReason: 'stop' | 'error';
  readonly providerMetadata: Record<string, unknown>;
} {
  const { structured, providerMetadata } = buildDossierPayload(dossier);
  const dossierCallId = `exploration-dossier:${Date.now()}`;
  const dossierOccurredAt = new Date().toISOString();
  const chunks: MessageStreamChunk[] = [
    { type: 'tool-call', toolCallId: dossierCallId, toolName: 'decision_explore', input: callInput, occurredAt: dossierOccurredAt },
    { type: 'tool-result', toolCallId: dossierCallId, toolName: 'decision_explore', output: structured, occurredAt: dossierOccurredAt },
  ];
  streamParts.push(
    { type: 'tool-call', toolCallId: dossierCallId, toolName: 'decision_explore', input: callInput },
    { type: 'tool-result', toolCallId: dossierCallId, toolName: 'decision_explore', output: structured },
  );

  const text = dossier.markdown;
  if (text) {
    streamParts.push({ type: 'text', text });
    chunks.push({ type: 'text-delta', text, occurredAt: new Date().toISOString() });
  }
  const finishReason = dossier.status === 'failed' ? 'error' : 'stop';
  chunks.push({ type: 'finish', finishReason, providerMetadata, occurredAt: new Date().toISOString() });
  return { chunks, text, finishReason, providerMetadata };
}

function handleExplorationStreamEvent(
  event: ExplorationStreamEvent,
  state: { finalDossier: ExplorationDossier | null; providerNotified: boolean },
  streamParts: StoredStreamPart[],
): { readonly chunk?: MessageStreamChunk; readonly notifyProvider: boolean } {
  let notifyProvider = false;
  if (event.type === 'exploration-started' && !state.providerNotified) {
    state.providerNotified = true;
    notifyProvider = true;
  }
  if (event.type === 'exploration-completed') {
    state.finalDossier = event.dossier;
    return { notifyProvider };
  }
  const mapped = mapExplorationEvent(event, new Date().toISOString());
  if (mapped.part) streamParts.push(mapped.part);
  return { chunk: mapped.chunk, notifyProvider };
}

function buildRunnerScope(input: DecisionExplorationStreamInput) {
  return {
    workspaceRoot: input.workspaceRoot ?? null,
    projectId: input.projectId ?? null,
    permittedMcpNames: input.permittedMcpNames ?? [],
    explicitModel: input.model ?? null,
    signal: input.abortSignal,
  };
}

/**
 * Streams pure System 1 decision-exploration runs as standard `MessageStreamChunk` events.
 * Never invokes any generative System 2 model or SDK.
 */
@Injectable()
export class DecisionExplorationStreamAdapter extends DecisionExplorationStreamPort {
  constructor(private readonly explorationRunner: ExplorationRunnerService) {
    super();
  }

  async *generateStream(input: DecisionExplorationStreamInput): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const streamParts: StoredStreamPart[] = [];
    const { request, callInput } = resolveRunnerRequest(input);
    const explorationStream = this.explorationRunner.runStream(request, buildRunnerScope(input));

    const state: { finalDossier: ExplorationDossier | null; providerNotified: boolean } = { finalDossier: null, providerNotified: false };
    let next = await explorationStream.next();
    while (!next.done) {
      const handled = handleExplorationStreamEvent(next.value, state, streamParts);
      if (handled.notifyProvider) await input.onProviderRequest?.();
      if (handled.chunk) yield handled.chunk;
      next = await explorationStream.next();
    }

    const finalized = buildFinalDossierChunks(state.finalDossier ?? next.value, callInput, streamParts);
    for (const chunk of finalized.chunks) yield chunk;
    return { text: finalized.text, streamParts, finishReason: finalized.finishReason, providerMetadata: finalized.providerMetadata };
  }
}
