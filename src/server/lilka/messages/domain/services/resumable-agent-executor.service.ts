import { Injectable } from '@nestjs/common';
import { CLOSED_EXECUTION_LIMITS, ClosedExecutionBudget, ClosedExecutionCapacityError, closedDiagnosticMessage } from './closed-execution-budget';

export type ActionCapability = {
  kind: string;
  id: string;
  name?: string;
};

export type ActionProposal = {
  id: string;
  operation: string;
  capability: ActionCapability;
};

export type ResolvedActionArgument = {
  value: unknown;
  source: string;
  sourceId?: string;
  version?: string;
  evidence?: string[];
};

export type ClosedObservation = {
  id: string;
  proposalId: string;
  capability: ActionCapability;
  arguments: Record<string, unknown>;
  resolvedArguments?: Record<string, ResolvedActionArgument>;
  ok: boolean;
  value?: unknown;
  presentation?: unknown;
  error?: string;
  evidence: string[];
};

export type ClosedExecutionResult = {
  status: 'completed' | 'waiting_input' | 'partial' | 'failed';
  stopReason: string;
  failedOperation?: { operation: string; capability?: ActionCapability };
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
  kind: 'catalog' | 'decision' | 'effect' | 'stop' | 'generation';
  proposalCount?: number;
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
  /** Internal lifecycle owner transfers charged result state into the live run. */
  retentionOwner?: object;
  retainedContext?: unknown;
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
  buildStep(observations: ClosedObservation[]): Promise<{ proposals: ActionProposal[]; capabilitySetHash: string }>;
  decide(input: { proposals: ActionProposal[]; observations: ClosedObservation[]; signal: AbortSignal }): Promise<Decision>;
  failedInvocationTrace?(): Array<Omit<ClosedExecutionTraceEntry, 'sequence'>>;
  resolveArguments(
    proposal: ActionProposal,
    observations: ClosedObservation[],
  ): Promise<{
    arguments: Record<string, ResolvedActionArgument>;
    requiredFields?: string[];
    missingInput?: { requestId: string; schema: Record<string, unknown> };
  }>;
  guardEffect(input: {
    proposal: ActionProposal;
    arguments: Record<string, ResolvedActionArgument>;
    completedEffectFingerprints: ReadonlySet<string>;
  }): Promise<{ allowed: true; fingerprint: string } | { allowed: false; code: string }>;
  executeEffect(input: {
    proposal: ActionProposal;
    arguments: Record<string, unknown>;
    fingerprint: string;
  }): Promise<{ ok: true; value: unknown; presentation?: unknown; evidence?: string[] } | { ok: false; error: string; evidence?: string[] }>;
  initialState?: Pick<ClosedExecutionResult, 'observations' | 'completedEffectFingerprints' | 'steps' | 'effects' | 'trace'>;
};

@Injectable()
export class ClosedAgentExecutorService {
  async execute(input: ClosedExecutionInput): Promise<ClosedExecutionResult> {
    const budget = new ClosedExecutionBudget();
    try {
      const result = await this.executeBounded(input, budget);
      if (input.retentionOwner) budget.transfer(input.retentionOwner);
      return result;
    } catch (error) {
      if (!(error instanceof ClosedExecutionCapacityError)) throw error;
      return {
        status: 'failed',
        stopReason: error.code,
        effectivePolicyHash: input.effectivePolicyHash,
        capabilitySetHash: '',
        observations: [],
        completedEffectFingerprints: [],
        steps: 0,
        effects: 0,
        generativeInvocations: 0,
        trace: [],
      };
    } finally {
      budget.close();
    }
  }
  private async executeBounded(input: ClosedExecutionInput, budget: ClosedExecutionBudget): Promise<ClosedExecutionResult> {
    const started = Date.now();
    if (input.retainedContext) budget.retain(input.retainedContext);
    const initial = input.initialState;
    if (
      initial &&
      (![initial.steps, initial.effects].every((value) => Number.isSafeInteger(value) && value >= 0) ||
        initial.steps > CLOSED_EXECUTION_LIMITS.steps ||
        initial.effects > CLOSED_EXECUTION_LIMITS.effects)
    )
      throw new ClosedExecutionCapacityError();
    const observations: ClosedObservation[] = budget.array(
      initialValue(initial, 'observations', []),
      CLOSED_EXECUTION_LIMITS.steps + CLOSED_EXECUTION_LIMITS.effects,
    );
    const completed = new Set<string>(budget.array(initialValue(initial, 'completedEffectFingerprints', []), CLOSED_EXECUTION_LIMITS.effects));
    const trace: ClosedExecutionTraceEntry[] = budget.array(initialValue(initial, 'trace', []), CLOSED_EXECUTION_LIMITS.traceEntries);
    const decisionState: DecisionState = {
      capabilitySetHash: '',
      steps: initialValue(initial, 'steps', 0),
      generativeInvocations: 0,
      decisionRecorded: false,
    };
    const effectState: EffectState = {
      effects: initialValue(initial, 'effects', 0),
      repeats: 0,
    };
    let activeOperation: NonNullable<ClosedExecutionResult['failedOperation']> = { operation: 'loop' };
    const finish = (
      status: ClosedExecutionResult['status'],
      stopReason: string,
      inputRequest?: ClosedExecutionResult['inputRequest'],
    ): ClosedExecutionResult => {
      if (inputRequest) budget.retain(inputRequest);
      return finishExecution(
        input,
        decisionState,
        effectState,
        observations,
        completed,
        trace,
        activeOperation,
        status,
        closedDiagnosticMessage(stopReason),
        inputRequest,
      );
    };

    if (!validExecutionLimits(input.limits))
      return finish(
        'failed',
        (Number.isFinite(input.limits.maxSteps) && input.limits.maxSteps > CLOSED_EXECUTION_LIMITS.steps) ||
          (Number.isFinite(input.limits.maxEffects) && input.limits.maxEffects > CLOSED_EXECUTION_LIMITS.effects) ||
          (Number.isFinite(input.limits.maxNoProgress) && input.limits.maxNoProgress > CLOSED_EXECUTION_LIMITS.noProgress)
          ? 'CLOSED_EXECUTION_LIMIT_EXCEEDED'
          : 'unbounded_loop',
      );

    try {
      while (decisionState.steps < input.limits.maxSteps) {
        if (trace.length >= CLOSED_EXECUTION_LIMITS.traceEntries) return finish('failed', 'CLOSED_EXECUTION_CAPACITY_EXCEEDED');
        activeOperation = { operation: 'loop' };
        const iteration = await performDecision(input, observations, trace, decisionState, started);
        if ('stop' in iteration) return finish(iteration.stop.status, iteration.stop.reason);
        const selected = iteration.proposals.find((proposal) => proposal.id === iteration.decision.proposalId);
        if (selected) activeOperation = { operation: selected.operation, capability: selected.capability };
        const outcome = await processDecision(input, iteration, observations, completed, trace, effectState, started);
        if ('continue' in outcome) continue;
        if (outcome.activeOperation) activeOperation = outcome.activeOperation;
        return finish(outcome.stop.status, outcome.stop.reason, outcome.stop.inputRequest);
      }
      return finish('partial', 'step_budget_exceeded');
    } catch (error) {
      return handleExecutionFailure(input, decisionState, trace, started, error, finish);
    }
  }
}

function initialValue<K extends keyof NonNullable<ClosedExecutionInput['initialState']>>(
  initial: ClosedExecutionInput['initialState'],
  key: K,
  fallback: NonNullable<ClosedExecutionInput['initialState']>[K],
): NonNullable<ClosedExecutionInput['initialState']>[K] {
  return initial ? initial[key] : fallback;
}

function handleExecutionFailure(
  input: ClosedExecutionInput,
  state: DecisionState,
  trace: ClosedExecutionTraceEntry[],
  started: number,
  error: unknown,
  finish: (status: ClosedExecutionResult['status'], reason: string) => ClosedExecutionResult,
): ClosedExecutionResult {
  if (error instanceof ClosedExecutionCapacityError) return finish('failed', error.code);
  const failed = input.failedInvocationTrace?.() ?? [];
  if (failed.length > CLOSED_EXECUTION_LIMITS.invocations) return finish('failed', 'CLOSED_EXECUTION_CAPACITY_EXCEEDED');
  if (!state.decisionRecorded) {
    try {
      for (const invocation of failed) trace.push({ ...invocation, sequence: trace.length + 1 });
    } catch (failure) {
      if (failure instanceof ClosedExecutionCapacityError) return finish('failed', failure.code);
      throw failure;
    }
  }
  if (input.signal.aborted) return finish('partial', 'cancelled');
  if (error instanceof ClosedExecutionTimeoutError) return finish('partial', 'timeout');
  const reason = closedDiagnosticMessage(error);
  try {
    trace.push({
      sequence: trace.length + 1,
      kind: 'stop',
      durationMs: Date.now() - started,
      outcome: reason,
    });
  } catch (failure) {
    if (failure instanceof ClosedExecutionCapacityError) return finish('failed', failure.code);
    throw failure;
  }
  return finish('failed', reason);
}

type EffectState = {
  effects: number;
  repeats: number;
  lastFingerprint?: string;
};
type DecisionState = {
  capabilitySetHash: string;
  steps: number;
  generativeInvocations: number;
  decisionRecorded: boolean;
};
type ProposalStop = {
  status: ClosedExecutionResult['status'];
  reason: string;
  inputRequest?: ClosedExecutionResult['inputRequest'];
};

async function processDecision(
  input: ClosedExecutionInput,
  iteration: { decision: Decision; proposals: ActionProposal[] },
  observations: ClosedObservation[],
  completed: Set<string>,
  trace: ClosedExecutionTraceEntry[],
  state: EffectState,
  started: number,
): Promise<
  | { continue: true }
  | {
      stop: ProposalStop;
      activeOperation?: NonNullable<ClosedExecutionResult['failedOperation']>;
    }
> {
  const { decision, proposals } = iteration;
  if (decision.action === 'observe' && decision.observation) {
    observations.push(decision.observation);
    return { continue: true };
  }
  const terminal = terminalDecision(decision.action);
  if (terminal) return { stop: { status: terminal.status, reason: terminal.reason } };
  const proposal = proposals.find(({ id }) => id === decision.proposalId);
  if (!proposal) return { stop: { status: 'failed', reason: 'proposal_missing' } };
  const activeOperation = {
    operation: proposal.operation,
    capability: proposal.capability,
  };
  const stop = await executeProposal(input, proposal, observations, completed, trace, state, started);
  return stop ? { stop, activeOperation } : { continue: true };
}

function finishExecution(
  input: ClosedExecutionInput,
  decision: DecisionState,
  effect: EffectState,
  observations: ClosedObservation[],
  completed: Set<string>,
  trace: ClosedExecutionTraceEntry[],
  activeOperation: NonNullable<ClosedExecutionResult['failedOperation']>,
  status: ClosedExecutionResult['status'],
  stopReason: string,
  inputRequest?: ClosedExecutionResult['inputRequest'],
): ClosedExecutionResult {
  const generativeTrace = trace.filter((entry) => entry.kind === 'generation' && entry.outcome === 'requested').length;
  const result: ClosedExecutionResult = {
    status,
    stopReason,
    effectivePolicyHash: input.effectivePolicyHash,
    capabilitySetHash: decision.capabilitySetHash,
    observations,
    completedEffectFingerprints: [...completed],
    steps: decision.steps,
    effects: effect.effects,
    generativeInvocations: Math.max(decision.generativeInvocations, generativeTrace),
    trace,
  };
  if (status !== 'completed') result.failedOperation = activeOperation;
  if (inputRequest) result.inputRequest = inputRequest;
  return result;
}

async function performDecision(
  input: ClosedExecutionInput,
  observations: ClosedObservation[],
  trace: ClosedExecutionTraceEntry[],
  state: DecisionState,
  started: number,
): Promise<{ decision: Decision; proposals: ActionProposal[] } | { stop: ProposalStop }> {
  state.decisionRecorded = false;
  input.signal.throwIfAborted();
  if (Date.now() - started >= input.limits.timeoutMs) return { stop: { status: 'partial', reason: 'timeout' } };
  const step = await bounded(input.buildStep(observations), input.limits.timeoutMs - (Date.now() - started), input.signal);
  state.capabilitySetHash ||= step.capabilitySetHash;
  if (!step.proposals.length) {
    trace.push({
      sequence: trace.length + 1,
      kind: 'catalog',
      proposalCount: 0,
      durationMs: Date.now() - started,
      outcome: 'no_authorized_capabilities',
    });
    return {
      stop: { status: 'partial', reason: 'no_authorized_capabilities' },
    };
  }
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
  state.steps += 1;
  recordDecisionTrace(trace, decision, decisionStarted);
  state.decisionRecorded = true;
  state.generativeInvocations += decision.generativeInvocations ?? 0;
  return state.generativeInvocations > 0 && !input.allowsConfiguredGeneration
    ? { stop: { status: 'failed', reason: 'generative_invocation_forbidden' } }
    : { decision, proposals: step.proposals };
}

async function executeProposal(
  input: ClosedExecutionInput,
  proposal: ActionProposal,
  observations: ClosedObservation[],
  completed: Set<string>,
  trace: ClosedExecutionTraceEntry[],
  state: EffectState,
  started: number,
): Promise<ProposalStop | null> {
  const resolved = await input.resolveArguments(proposal, observations);
  if (resolved.missingInput)
    return {
      status: 'waiting_input',
      reason: 'input_required',
      inputRequest: { ...resolved.missingInput, proposalId: proposal.id },
    };
  if (state.effects >= input.limits.maxEffects) return { status: 'partial', reason: 'effect_budget_exceeded' };
  const guard = await input.guardEffect({
    proposal,
    arguments: resolved.arguments,
    completedEffectFingerprints: completed,
  });
  if (!guard.allowed) return { status: 'partial', reason: guard.code };
  state.repeats = guard.fingerprint === state.lastFingerprint ? state.repeats + 1 : 0;
  state.lastFingerprint = guard.fingerprint;
  if (state.repeats > input.limits.maxNoProgress) return { status: 'partial', reason: 'no_progress' };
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
  state.effects += 1;
  // Preserve accepted effect identity even if its output cannot fit retained state.
  if (effect.ok) completed.add(guard.fingerprint);
  recordEffect(trace, observations, proposal, resolved.arguments, values, guard.fingerprint, effect, effectStarted);
  if (!effect.ok) return { status: 'partial', reason: effect.error };
  return null;
}

function validExecutionLimits(limits: ClosedExecutionInput['limits']): boolean {
  return (
    Number.isSafeInteger(limits.maxSteps) &&
    limits.maxSteps >= 1 &&
    limits.maxSteps <= CLOSED_EXECUTION_LIMITS.steps &&
    Number.isSafeInteger(limits.maxEffects) &&
    limits.maxEffects >= 0 &&
    limits.maxEffects <= CLOSED_EXECUTION_LIMITS.effects &&
    Number.isSafeInteger(limits.maxNoProgress) &&
    limits.maxNoProgress >= 0 &&
    limits.maxNoProgress <= CLOSED_EXECUTION_LIMITS.noProgress &&
    Number.isFinite(limits.timeoutMs) &&
    limits.timeoutMs > 0
  );
}

function recordDecisionTrace(trace: ClosedExecutionTraceEntry[], decision: Decision, started: number): void {
  if ((decision.invocations?.length ?? 0) > CLOSED_EXECUTION_LIMITS.invocations) throw new ClosedExecutionCapacityError();
  if (decision.invocations?.length) {
    for (const invocation of decision.invocations) trace.push({ ...invocation, sequence: trace.length + 1 });
    return;
  }
  trace.push({
    sequence: trace.length + 1,
    kind: 'decision',
    ...decision.trace,
    durationMs: Date.now() - started,
    outcome: decision.action,
  });
}

function terminalDecision(action: Decision['action']): { status: ClosedExecutionResult['status']; reason: string } | null {
  if (action === 'done') return { status: 'completed', reason: 'done' };
  if (action === 'abstain') return { status: 'partial', reason: 'abstained' };
  return action === 'ask_user' ? { status: 'waiting_input', reason: 'input_required' } : null;
}

function recordEffect(
  trace: ClosedExecutionTraceEntry[],
  observations: ClosedObservation[],
  proposal: ActionProposal,
  resolved: Record<string, ResolvedActionArgument>,
  values: Record<string, unknown>,
  fingerprint: string,
  effect: Awaited<ReturnType<ClosedExecutionInput['executeEffect']>>,
  started: number,
): void {
  trace.push({
    sequence: trace.length + 1,
    kind: 'effect',
    effectIdentity: {
      proposalId: proposal.id,
      capabilityId: proposal.capability.id,
      fingerprint,
    },
    argumentProvenance: Object.fromEntries(Object.entries(resolved).map(([key, value]) => [key, value.source])),
    durationMs: Date.now() - started,
    outcome: effect.ok ? 'completed' : 'failed',
  });
  observations.push({
    id: `observation:${observations.length + 1}`,
    proposalId: proposal.id,
    capability: proposal.capability,
    arguments: values,
    resolvedArguments: resolved,
    ok: effect.ok,
    ...(effect.ok
      ? {
          value: effect.value,
          ...(effect.presentation ? { presentation: effect.presentation } : {}),
        }
      : { error: effect.error }),
    evidence: effect.evidence ?? [],
  });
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
