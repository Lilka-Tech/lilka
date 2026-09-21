import { z } from 'zod';
import type { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import type { OperationalResult } from '@/server/shared/types/operational-result';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type { UUID } from '@/server/shared/types/uuid';

export const DECISION_DOMAIN_TOOL_ROUTING = 'tool_routing' as const;
export const DECISION_DOMAIN_TOOL_ARGS_CLOSED = 'tool_args_closed' as const;
export const DECISION_DOMAIN_SUBAGENT_ROUTING = 'subagent_routing' as const;
export const DECISION_DOMAIN_MEMORY_ROUTING = 'memory_routing' as const;
export const DECISION_DOMAIN_KNOWLEDGE_GATE = 'knowledge_gate' as const;
export const DECISION_DOMAIN_WORKFLOW_TRANSITION = 'workflow_transition' as const;

export const DECISION_DOMAINS = [
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_SUBAGENT_ROUTING,
  DECISION_DOMAIN_MEMORY_ROUTING,
  DECISION_DOMAIN_KNOWLEDGE_GATE,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
] as const;

export type DecisionDomain = (typeof DECISION_DOMAINS)[number];

export const ROUTING_ACTION_INVOKE_TOOL = 'INVOKE_TOOL' as const;
export const ROUTING_ACTION_SYSTEM_2 = 'SYSTEM_2' as const;
export const ROUTING_ACTION_DONE = 'DONE' as const;
export const ROUTING_ACTION_DELEGATE = 'DELEGATE' as const;
export const ROUTING_ACTION_UNSUPPORTED = 'UNSUPPORTED' as const;

export type RoutingAction =
  | typeof ROUTING_ACTION_INVOKE_TOOL
  | typeof ROUTING_ACTION_SYSTEM_2
  | typeof ROUTING_ACTION_DONE
  | typeof ROUTING_ACTION_DELEGATE
  | typeof ROUTING_ACTION_UNSUPPORTED;

export const MEMORY_ACTION_SEARCH = 'SEARCH' as const;
export const MEMORY_ACTION_STORE = 'STORE' as const;
export const MEMORY_ACTION_UPDATE = 'UPDATE' as const;
export const MEMORY_ACTION_MERGE = 'MERGE' as const;
export const MEMORY_ACTION_IGNORE = 'IGNORE' as const;

export type MemoryAction =
  | typeof MEMORY_ACTION_SEARCH
  | typeof MEMORY_ACTION_STORE
  | typeof MEMORY_ACTION_UPDATE
  | typeof MEMORY_ACTION_MERGE
  | typeof MEMORY_ACTION_IGNORE;

export type MemoryScope = 'USER' | 'PROJECT' | 'AGENT' | 'AGENCY' | 'SESSION';

export const SUBAGENT_STRATEGY_PARALLEL = 'parallel' as const;
export const SUBAGENT_STRATEGY_SEQUENTIAL = 'sequential' as const;

export type SubagentStrategy = typeof SUBAGENT_STRATEGY_PARALLEL | typeof SUBAGENT_STRATEGY_SEQUENTIAL;

export const WORKFLOW_TRANSITION_CONTINUE = 'CONTINUE' as const;
export const WORKFLOW_TRANSITION_RETRY = 'RETRY' as const;
export const WORKFLOW_TRANSITION_BACKOFF = 'BACKOFF' as const;
export const WORKFLOW_TRANSITION_LOOPBACK = 'LOOPBACK' as const;
export const WORKFLOW_TRANSITION_DELEGATE = 'DELEGATE' as const;
export const WORKFLOW_TRANSITION_ASK_HUMAN = 'ASK_HUMAN' as const;
export const WORKFLOW_TRANSITION_DONE = 'DONE' as const;
export const WORKFLOW_TRANSITION_SYSTEM_2 = 'SYSTEM_2' as const;

export type WorkflowTransitionKind =
  | typeof WORKFLOW_TRANSITION_CONTINUE
  | typeof WORKFLOW_TRANSITION_RETRY
  | typeof WORKFLOW_TRANSITION_BACKOFF
  | typeof WORKFLOW_TRANSITION_LOOPBACK
  | typeof WORKFLOW_TRANSITION_DELEGATE
  | typeof WORKFLOW_TRANSITION_ASK_HUMAN
  | typeof WORKFLOW_TRANSITION_SYSTEM_2
  | typeof WORKFLOW_TRANSITION_DONE
  | typeof ROUTING_ACTION_SYSTEM_2;

export const DecisionPolicySchema = z
  .object({
    enabledDomains: z.array(z.enum(DECISION_DOMAINS)).optional(),
    thresholds: z
      .object({
        default: z.number().min(0).max(1).optional(),
      })
      .catchall(z.number().min(0).max(1))
      .optional(),
    preferSpeculativeFanOut: z.boolean().optional(),
    maxStaleRetries: z.number().int().min(0).max(5).optional(),
    inlineTimeoutMs: z.number().int().min(100).max(30_000).optional(),
  })
  .strict();

export type DecisionPolicy = z.infer<typeof DecisionPolicySchema>;

export type DecisionCandidate = {
  id: string;
  label: string;
  kind: string;
  metadata?: Record<string, unknown>;
};

type DecisionQuestionBase = {
  id: string;
  instruction: string;
  speculative?: boolean;
  parentQuestionId?: string;
  parentOptionId?: string;
};

export type OrderedScoreLevel = {
  id: string;
  label: string;
  value: number;
};

export type DecisionQuestion =
  | (DecisionQuestionBase & { kind: 'choice'; options: DecisionCandidate[] })
  | (DecisionQuestionBase & { kind: 'score'; levels: OrderedScoreLevel[] })
  | (DecisionQuestionBase & { kind: 'noul'; proposition: string; criteria?: { false: string; true: string } });

/** Candidate selection is meaningful only for choice questions. */
export function choiceOptions(question: DecisionQuestion): DecisionCandidate[] {
  return question.kind === 'choice' ? question.options : [];
}

export type DecisionAnswer =
  | {
      questionId: string;
      kind: 'choice';
      selectedId: string;
      probabilities: Record<string, number>;
      confidence?: number;
    }
  | {
      questionId: string;
      kind: 'score';
      expected: number;
      legend: OrderedScoreLevel[];
      probabilities: Record<string, number>;
      confidence?: number;
    }
  | { questionId: string; kind: 'noul'; probabilityTrue: number; confidence?: number };

export type DecisionSpace = {
  domain: DecisionDomain;
  candidateSetVersion: string;
  questions: DecisionQuestion[];
};

export type DecisionSelection = {
  questionId: string;
  candidateId: string;
  label: string;
  probability?: number;
  /** Explicit engine confidence; never substituted with the candidate probability. */
  confidence?: number;
};

export type SubagentRoutingPlan = {
  agentIds: UUID[];
  strategy: SubagentStrategy;
  count: number;
};

export type MemoryRoutingPlan = {
  action: MemoryAction;
  scope: MemoryScope;
};

export type WorkflowTransitionPlan = {
  kind: WorkflowTransitionKind;
  targetStepId?: string;
};

export type DecisionResult = {
  domain: DecisionDomain;
  answers?: DecisionAnswer[];
  selections: DecisionSelection[];
  routingAction?: RoutingAction;
  selectedToolName?: string;
  closedArgs?: Record<string, unknown>;
  selectedChunkIds?: string[];
  selectedMemoryIds?: string[];
  subagentPlan?: SubagentRoutingPlan;
  memoryAction?: MemoryRoutingPlan;
  workflowTransition?: WorkflowTransitionPlan;
  confidence?: number;
  alternatives?: Array<{ candidateId: string; probability?: number }>;
  backend: DecisionBackendKind | string;
  durationMs: number;
  stale?: boolean;
  fanOutUsed?: boolean;
  raw?: Record<string, unknown>;
  operationalResult?: OperationalResult;
};

export type DecisionRequest = {
  domain: DecisionDomain;
  state: RuntimeStateSnapshot;
  space: DecisionSpace;
  backendConfig?: Record<string, unknown>;
  externalModelId?: string;
  apiKey?: string;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
};

export type SubagentCandidate = {
  agentId: UUID;
  name: string;
  description?: string;
};

export type MemoryScopeCandidate = {
  scope: MemoryScope;
  authorized: boolean;
  /** Operations the runtime exposes for this scope; omission permits search/selection only. */
  actions?: MemoryAction[];
  /** Runtime-owned retrieved entries; present only while selecting injected context. */
  entries?: Array<{ id: string; title: string; summary: string }>;
};

export type KnowledgeChunkCandidate = {
  chunkId: UUID;
  score: number;
  sourceTitle?: string;
  summary?: string;
};

export type WorkflowTransitionCandidate = {
  kind: WorkflowTransitionKind;
  targetStepId?: string;
  label: string;
};

export type RuntimeConstraints = {
  /** Closed-world executions must never request generative escalation. */
  allowSystem2?: boolean;
  /** A controller can only finish after the current execution has a useful result. */
  allowCompletion?: boolean;
  maxSubagentDepth?: number;
  maxParallelSubagents?: number;
  contextWindowBudget?: number;
};

export type RuntimeArtifactSummary = {
  kind: string;
  summary: string;
};

export type RuntimeObservationArtifact = {
  kind: 'observation';
  id: string;
  source: { proposalId: string; capabilityKind: string; capabilityId: string };
  arguments: Record<string, unknown>;
  ok: boolean;
  output?: unknown;
  error?: string;
  evidence: string[];
  reduction: { truncated: boolean; originalBytes: number; projectedBytes: number };
};

export type RuntimeStateSnapshot = {
  stateVersion: string;
  goal?: string;
  conversationId?: string;
  taskId?: string;
  stepId?: string;
  agencyId?: string;
  projectId?: string;
  agentId?: string;
  modelCallId?: string;
  availableTools: Array<{ name: string; description: string; selectionPath?: 'delegation' }>;
  toolArgumentSchemas?: Record<string, ToolParametersSchema>;
  availableAgents?: SubagentCandidate[];
  memoryCandidates?: MemoryScopeCandidate[];
  knowledgeCandidates?: KnowledgeChunkCandidate[];
  workflowTransitions?: WorkflowTransitionCandidate[];
  permissions: {
    toolUseMode: string;
    toolPermissionCount: number;
    sandboxFlags?: string[];
  };
  constraints?: RuntimeConstraints;
  artifacts?: Array<RuntimeArtifactSummary | RuntimeObservationArtifact>;
  artifactReduction?: { total: number; included: number; omitted: number; maxItems: number; maxBytesPerObservation: number };
};

export type ShadowDecisionRecord = {
  result: DecisionResult;
  space: DecisionSpace;
  state: RuntimeStateSnapshot;
  domain: DecisionDomain;
};

export type DecisionDivergence = {
  domain: DecisionDomain;
  shadowRoutingAction?: RoutingAction;
  shadowToolName?: string;
  actualToolName?: string;
  match: boolean;
};

export type MaterializedToolRouting = {
  toolName: string;
  skipLlmToolSelection: boolean;
  closedArgs?: Record<string, unknown>;
};

export type ClassifiedParameter = {
  name: string;
  closed: boolean;
  enumValues?: string[];
  /** Original JSON values; labels must never turn booleans or numbers into strings. */
  values?: unknown[];
};
