import { Injectable } from '@nestjs/common';
import type { CapabilityProposal } from '../../domain/services/capability-proposal-builder.service';
import type { ResolvedArgument } from '../../domain/services/closed-argument-resolver.service';

export type ClosedObservation = {
  id: string;
  proposalId: string;
  capability: CapabilityProposal['capability'];
  arguments: Record<string, unknown>;
  resolvedArguments?: Record<string, ResolvedArgument>;
  ok: boolean;
  value?: unknown;
  presentation?: unknown;
  error?: string;
  evidence: string[];
};

export type ClosedExecutionResult = {
  status: 'completed' | 'waiting_input' | 'partial' | 'failed';
  stopReason: string;
  failedOperation?: { operation: string; capability?: CapabilityProposal['capability'] };
  effectivePolicyHash: string;
  capabilitySetHash: string;
  observations: ClosedObservation[];
  completedEffectFingerprints: string[];
  steps: number;
  effects: number;
  generativeInvocations: number;
  inputRequest?: {
    requestId: string;
    schema: Record<string, unknown>;
    proposalId?: string;
  };
  trace: ClosedExecutionTraceEntry[];
};

export type ClosedExecutionTraceEntry = {
  sequence: number;
  kind: 'decision' | 'effect' | 'stop' | 'generation';
  questionKind?: 'choice' | 'score' | 'noul';
  confidence?: number;
  probability?: number;
  questionId?: string;
  engine?: {
    kind: 'decision' | 'model';
    configuredEngineId: string;
    provider: string;
    model?: string;
  };
  effectIdentity?: {
    proposalId: string;
    capabilityId: string;
    fingerprint: string;
  };
  threshold?: number;
  probabilityThreshold?: number;
  normalized?: unknown;
  contract?: unknown;
  argumentProvenance?: Record<string, string>;
  fallback?: string;
  durationMs: number;
  outcome: string;
};

type Decision = {
  action: 'execute' | 'done' | 'ask_user' | 'abstain' | 'observe';
  observation?: ClosedObservation;
  proposalId?: string;
  decision?: unknown;
  generativeInvocations?: number;
  trace?: Pick<ClosedExecutionTraceEntry, 'questionKind' | 'confidence' | 'probability' | 'fallback'>;
  invocations?: Array<Omit<ClosedExecutionTraceEntry, 'sequence'>>;
};

export type ClosedExecutionInput = {
  runId: string;
  effectivePolicyHash: string;
  signal: AbortSignal;
  /** Set only by the composition root when an explicit generation route exists. */
  allowsConfiguredGeneration?: boolean;
  limits: {
    maxSteps: number;
    maxEffects: number;
    maxNoProgress: number;
    timeoutMs: number;
  };
  buildStep(observations: ClosedObservation[]): Promise<{ proposals: CapabilityProposal[]; capabilitySetHash: string }>;
  decide(input: { proposals: CapabilityProposal[]; observations: ClosedObservation[]; signal: AbortSignal }): Promise<Decision>;
  failedInvocationTrace?(): Array<Omit<ClosedExecutionTraceEntry, 'sequence'>>;
  resolveArguments(
    proposal: CapabilityProposal,
    observations: ClosedObservation[],
  ): Promise<{
    arguments: Record<string, ResolvedArgument>;
    requiredFields?: string[];
    missingInput?: { requestId: string; schema: Record<string, unknown> };
  }>;
  guardEffect(input: {
    proposal: CapabilityProposal;
    arguments: Record<string, ResolvedArgument>;
    completedEffectFingerprints: ReadonlySet<string>;
  }): Promise<{ allowed: true; fingerprint: string } | { allowed: false; code: string }>;
  executeEffect(input: {
    proposal: CapabilityProposal;
    arguments: Record<string, unknown>;
    fingerprint: string;
  }): Promise<{ ok: true; value: unknown; presentation?: unknown; evidence?: string[] } | { ok: false; error: string; evidence?: string[] }>;
  initialState?: Pick<ClosedExecutionResult, 'observations' | 'completedEffectFingerprints' | 'steps' | 'effects' | 'trace'>;
};

@Injectable()
export class ClosedAgentExecutorService {
  async execute(input: ClosedExecutionInput): Promise<ClosedExecutionResult> {
    const started = Date.now();
    const observations: ClosedObservation[] = structuredClone(input.initialState?.observations ?? []);
    const completed = new Set<string>(input.initialState?.completedEffectFingerprints ?? []);
    const trace: ClosedExecutionTraceEntry[] = structuredClone(input.initialState?.trace ?? []);
    let capabilitySetHash = '';
    let steps = input.initialState?.steps ?? 0;
    let effects = input.initialState?.effects ?? 0;
    let generativeInvocations = 0;
    let lastFingerprint: string | undefined;
    let repeats = 0;
    let decisionRecorded = false;
    let activeOperation: NonNullable<ClosedExecutionResult['failedOperation']> = { operation: 'loop' };
    const finish = (
      status: ClosedExecutionResult['status'],
      stopReason: string,
      inputRequest?: ClosedExecutionResult['inputRequest'],
    ): ClosedExecutionResult => ({
      status,
      stopReason,
      ...(status !== 'completed' ? { failedOperation: activeOperation } : {}),
      effectivePolicyHash: input.effectivePolicyHash,
      capabilitySetHash,
      observations,
      completedEffectFingerprints: [...completed],
      steps,
      effects,
      generativeInvocations: Math.max(generativeInvocations, trace.filter((entry) => entry.kind === 'generation' && entry.outcome === 'requested').length),
      ...(inputRequest ? { inputRequest } : {}),
      trace,
    });

    if (
      !Number.isSafeInteger(input.limits.maxSteps) ||
      input.limits.maxSteps < 1 ||
      !Number.isSafeInteger(input.limits.maxEffects) ||
      input.limits.maxEffects < 0 ||
      !Number.isSafeInteger(input.limits.maxNoProgress) ||
      input.limits.maxNoProgress < 0 ||
      !Number.isFinite(input.limits.timeoutMs) ||
      input.limits.timeoutMs <= 0
    )
      return finish('failed', 'unbounded_loop');

    try {
      while (steps < input.limits.maxSteps) {
        activeOperation = { operation: 'loop' };
        decisionRecorded = false;
        input.signal.throwIfAborted();
        if (Date.now() - started >= input.limits.timeoutMs) return finish('partial', 'timeout');
        const step = await bounded(input.buildStep(observations), input.limits.timeoutMs - (Date.now() - started), input.signal);
        capabilitySetHash ||= step.capabilitySetHash;
        const decisionStarted = Date.now();
        const decision = await bounded(
          input.decide({
            proposals: step.proposals,
            observations,
            signal: input.signal,
          }),
          input.limits.timeoutMs - (Date.now() - started),
          input.signal,
        );
        steps += 1;
        if (decision.invocations?.length) {
          for (const invocation of decision.invocations) trace.push({ ...invocation, sequence: trace.length + 1 });
        } else
          trace.push({
            sequence: trace.length + 1,
            kind: 'decision',
            ...decision.trace,
            durationMs: Date.now() - decisionStarted,
            outcome: decision.action,
          });
        decisionRecorded = true;
        generativeInvocations += decision.generativeInvocations ?? 0;
        if (generativeInvocations > 0 && !input.allowsConfiguredGeneration) return finish('failed', 'generative_invocation_forbidden');
        if (decision.action === 'observe' && decision.observation) {
          observations.push(decision.observation);
          continue;
        }
        if (decision.action === 'done') return finish('completed', 'done');
        if (decision.action === 'abstain') return finish('partial', 'abstained');
        if (decision.action === 'ask_user') return finish('waiting_input', 'input_required');
        const proposal = step.proposals.find(({ id }) => id === decision.proposalId);
        if (!proposal) return finish('failed', 'proposal_missing');
        activeOperation = { operation: proposal.operation, capability: proposal.capability };
        const resolved = await input.resolveArguments(proposal, observations);
        if (resolved.missingInput)
          return finish('waiting_input', 'input_required', {
            ...resolved.missingInput,
            proposalId: proposal.id,
          });
        if (effects >= input.limits.maxEffects) return finish('partial', 'effect_budget_exceeded');
        const guard = await input.guardEffect({
          proposal,
          arguments: resolved.arguments,
          completedEffectFingerprints: completed,
        });
        if (!guard.allowed) return finish('partial', guard.code);
        repeats = guard.fingerprint === lastFingerprint ? repeats + 1 : 0;
        lastFingerprint = guard.fingerprint;
        if (repeats > input.limits.maxNoProgress) return finish('partial', 'no_progress');
        const values = Object.fromEntries(Object.entries(resolved.arguments).map(([key, value]) => [key, value.value]));
        const effectStarted = Date.now();
        const effect = await bounded(
          input.executeEffect({
            proposal,
            arguments: values,
            fingerprint: guard.fingerprint,
          }),
          input.limits.timeoutMs - (Date.now() - started),
          input.signal,
        );
        effects += 1;
        trace.push({
          sequence: trace.length + 1,
          kind: 'effect',
          effectIdentity: {
            proposalId: proposal.id,
            capabilityId: proposal.capability.id,
            fingerprint: guard.fingerprint,
          },
          argumentProvenance: Object.fromEntries(Object.entries(resolved.arguments).map(([key, value]) => [key, value.source])),
          durationMs: Date.now() - effectStarted,
          outcome: effect.ok ? 'completed' : 'failed',
        });
        observations.push({
          id: `observation:${observations.length + 1}`,
          proposalId: proposal.id,
          capability: proposal.capability,
          arguments: values,
          resolvedArguments: resolved.arguments,
          ok: effect.ok,
          ...(effect.ok
            ? {
                value: effect.value,
                ...(effect.presentation ? { presentation: effect.presentation } : {}),
              }
            : { error: effect.error }),
          evidence: effect.evidence ?? [],
        });
        if (effect.ok) completed.add(guard.fingerprint);
        else return finish('partial', effect.error);
      }
      return finish('partial', 'step_budget_exceeded');
    } catch (error) {
      if (!decisionRecorded) for (const invocation of input.failedInvocationTrace?.() ?? []) trace.push({ ...invocation, sequence: trace.length + 1 });
      if (input.signal.aborted) return finish('partial', 'cancelled');
      if (error instanceof ClosedExecutionTimeoutError) return finish('partial', 'timeout');
      const reason = error instanceof Error ? error.message : 'closed_execution_failed';
      trace.push({
        sequence: trace.length + 1,
        kind: 'stop',
        durationMs: Date.now() - started,
        outcome: reason,
      });
      return finish('failed', reason);
    }
  }
}

class ClosedExecutionTimeoutError extends Error {}

async function bounded<T>(work: Promise<T>, timeoutMs: number, signal: AbortSignal): Promise<T> {
  if (timeoutMs <= 0) throw new ClosedExecutionTimeoutError();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  const stopped = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new ClosedExecutionTimeoutError()), timeoutMs);
    abort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([work, stopped]);
  } finally {
    if (timer) clearTimeout(timer);
    if (abort) signal.removeEventListener('abort', abort);
  }
}
