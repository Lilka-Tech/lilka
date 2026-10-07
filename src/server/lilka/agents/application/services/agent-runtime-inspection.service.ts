import { createHash } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { decisionQuestionKindsFor } from '@/server/lilka/models/domain/services/decision-question-kinds';
import type { RuntimeInspectionPort } from '@/server/shared/modules/runtime/runtime-inspection.port';
import { ActionSurfaceConfigSchema } from '@/server/shared/types/action-surface';

const EngineInspectionSchema = z.object({
  kind: z.enum(['model', 'acp']),
  ref: z.string(),
  name: z.string(),
  capabilities: z.array(z.string()),
  interactionKind: z.enum(['generative', 'choice']),
});

const OperationInspectionSchema = z.object({
  operation: z.string(),
  controller: z.literal('generative'),
  engine: EngineInspectionSchema.nullable(),
  questionKind: z.literal('choice').nullable(),
  fallbackOn: z.array(z.string()),
  onUnsupported: z.enum(['error', 'skip']).nullable(),
  source: z.literal('agent').nullable(),
  capabilityScope: z.object({
    allowed: z.array(z.string()),
    denied: z.array(z.string()),
    dynamicCatalog: z.literal(true),
  }),
  argumentCoverage: z.object({
    status: z.enum(['dynamic', 'not_applicable']),
    sources: z.array(z.string()),
  }),
  contractStatus: z.enum(['available', 'not_applicable', 'unavailable']),
  contractReason: z.string().optional(),
  contract: z.unknown().optional(),
  executionLimits: z.unknown().optional(),
  limits: z.object({
    timeoutMs: z.number().nullable(),
    maxRetries: z.number().nullable(),
    minConfidence: z.number().nullable(),
  }),
  status: z.enum(['compatible', 'unavailable', 'incompatible', 'unconfigured']),
  diagnostics: z.array(z.object({ code: z.string(), message: z.string() })),
});

export const RuntimeInspectionSchema = z.object({
  controller: z.literal('generative'),
  actionSurface: ActionSurfaceConfigSchema.extend({
    discovery: z.literal('required'),
    decision: z.literal('choice'),
    generation: z.enum(['unavailable', 'after_choice', 'delegated_after_choice']),
    generationModelId: z.string().nullable(),
  }),
  effectivePolicyHash: z.string(),
  capabilitySetHash: z.string().nullable(),
  capabilitySetHashStatus: z.enum(['runtime_snapshot_required', 'available']),
  knowledgeRetrieval: z.boolean(),
  toolFilter: z.null(),
  hasSubagentRoute: z.boolean(),
  loopEngine: z.object({
    kind: z.enum(['model', 'acp', 'none']),
    ref: z.string().nullable(),
  }),
  toolRoutingEngine: z.object({
    kind: z.enum(['model', 'acp', 'none']),
    ref: z.string().nullable(),
  }),
  operations: z.array(OperationInspectionSchema),
  compatibilityDiagnostics: z.array(
    z.object({
      code: z.string(),
      operation: z.string().optional(),
      message: z.string(),
    }),
  ),
  decisionGraph: z
    .object({
      version: z.number().int(),
      revision: z.number().int(),
      questions: z.array(z.object({ id: z.string(), kind: z.enum(['choice', 'noul', 'score']), prompt: z.string(), enabled: z.boolean(), order: z.number() })),
      routes: z.array(z.object({ id: z.string(), from: z.string(), port: z.string(), to: z.string(), priority: z.number(), enabled: z.boolean() })),
      diagnostics: z.array(z.object({ code: z.string(), message: z.string() })),
    })
    .nullable(),
});

type InspectionInput = {
  agent: any;
  projectId: string;
  userPrompt?: string;
  selectedToolName?: string;
};

export class AgentRuntimeInspector {
  constructor(private readonly runtime?: RuntimeInspectionPort) {}

  async inspect(input: InspectionInput) {
    if (input.agent.scopeProjectId !== input.projectId)
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Agent not found in project',
      });
    const engines = (input.agent.resolvedExecutionSequence ?? []).map(({ type, id, entity }: any) => ({
      kind: type,
      ref: id,
      name: typeof entity?.name === 'string' ? entity.name : id,
      capabilities: capabilities(type, entity),
      interactionKind: type === 'model' && entity?.interactionKind === 'choice' ? 'choice' : 'generative',
    }));
    const diagnostics: Array<{ code: string; message: string }> = [];
    let runtimeFacts: any = null;
    try {
      runtimeFacts = await this.runtime?.inspectCapabilities({
        agentId: input.agent.id,
        projectId: input.projectId,
      });
    } catch (error) {
      diagnostics.push({
        code: 'runtime_inspection_unavailable',
        message: error instanceof Error ? error.message : String(error),
      });
    }
    const effectivePlanHash = hash(engines.map(({ kind, ref }: any) => ({ kind, ref })));
    const primary = engines[0] ?? null;
    const allowedTools = (input.agent.toolCallPermissions ?? [])
      .flatMap((permission: any) => [
        ...(permission.tool?.name ? [permission.tool.name] : []),
        ...(permission.mcp?.tools ?? []).map((tool: any) => tool.name).filter(Boolean),
        ...(permission.advisorAgent?.name ? [`advisor:${permission.advisorAgent.name}`] : []),
      ])
      .sort();
    const graphInfo = inspectGraph(input.agent, allowedTools);
    const defaults = (input.agent.decisionGraph?.defaultResponses ?? input.agent.defaultResponses ?? []).map((response: { id: string; label: string }) => ({
      id: response.id,
      label: response.label,
    }));
    const operations = engines.map((engine: any, index: number) => inspectEngineOperation(engine, index, engines.length, allowedTools, defaults, graphInfo));
    return RuntimeInspectionSchema.parse({
      controller: 'generative',
      actionSurface: {
        ...ActionSurfaceConfigSchema.parse(input.agent.actionSurface ?? { providerTimeoutMs: 10_000 }),
        discovery: 'required',
        decision: 'choice',
        generation: primary?.interactionKind === 'choice' ? (input.agent.generationModel ? 'delegated_after_choice' : 'unavailable') : 'after_choice',
        generationModelId: input.agent.generationModelId ?? null,
      },
      effectivePolicyHash: effectivePlanHash,
      capabilitySetHash:
        runtimeFacts?.capabilitySetHash ??
        hash(
          engines.map(({ kind, ref, capabilities, interactionKind }: any) => ({
            kind,
            ref,
            capabilities,
            interactionKind,
          })),
        ),
      capabilitySetHashStatus: 'available',
      knowledgeRetrieval: Boolean(input.agent.injectKnowledgeContext),
      toolFilter: null,
      hasSubagentRoute: (input.agent.toolCallPermissions ?? []).some((permission: any) => Boolean(permission.advisorAgent)),
      loopEngine: primary ? { kind: primary.kind, ref: primary.ref } : { kind: 'none', ref: null },
      toolRoutingEngine: primary ? { kind: primary.kind, ref: primary.ref } : { kind: 'none', ref: null },
      operations,
      compatibilityDiagnostics: diagnostics,
      decisionGraph: graphInfo.inspection,
    });
  }
}

function capabilities(type: string, entity: any): string[] {
  if (type === 'acp') return ['stream', 'tools'];
  if (entity?.interactionKind === 'choice') return ['choice', 'tools'];
  return [...(entity?.supportsStreaming === false ? [] : ['stream']), ...(entity?.supportsTools === false ? [] : ['tools'])];
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

type GraphInspection = z.infer<typeof RuntimeInspectionSchema>['decisionGraph'];
type GraphInfo = { inspection: GraphInspection; maxSteps?: number; diagnostics: Array<{ code: string; message: string }> };

function inspectGraph(agent: any, allowedTools: string[]): GraphInfo {
  const graph = agent.decisionGraph ?? null;
  if (!graph) return { inspection: null, diagnostics: [] };
  // Decision Card v2 — the single-Decision authoring model nests its typed questions inside the
  // `decision` node, so surface those alongside any dormant top-level question nodes. Nested
  // questions inherit the parent decision's enabled/order for the read-only inspection view.
  const topLevelQuestions = graph.nodes
    .filter((node: any) => ['choice', 'noul', 'score'].includes(node.kind))
    .map((node: any) => ({ id: node.id, kind: node.kind, prompt: node.prompt, enabled: node.enabled, order: node.order }));
  const decisionQuestions = graph.nodes
    .filter((node: any) => node.kind === 'decision')
    .flatMap((node: any) =>
      (node.questions ?? []).map((question: any) => ({
        id: question.id,
        kind: question.kind,
        prompt: question.prompt,
        enabled: node.enabled ?? true,
        order: node.order ?? 0,
      })),
    );
  const questions = [...topLevelQuestions, ...decisionQuestions];
  const selectedModel = (agent.resolvedExecutionSequence ?? []).find(
    (entry: any) => entry.type === 'model' && entry.entity?.interactionKind === 'choice',
  )?.entity;
  const diagnostics = graphDiagnostics(graph.nodes, questions, selectedModel, allowedTools);
  return {
    maxSteps: graph.maxSteps,
    diagnostics,
    inspection: {
      version: graph.version,
      revision: graph.revision,
      questions,
      routes: graph.edges.map((edge: any) => ({ id: edge.id, from: edge.from, port: edge.port, to: edge.to, priority: edge.priority, enabled: edge.enabled })),
      diagnostics,
    },
  };
}

function graphDiagnostics(nodes: any[], questions: any[], selectedModel: any, allowedTools: string[]): Array<{ code: string; message: string }> {
  const supported = selectedModel ? decisionQuestionKindsFor(selectedModel) : [];
  const diagnostics = questions
    .filter((node: any) => node.enabled && !supported.includes(node.kind))
    .map((node: any) => ({ code: 'unsupported_question_kind', message: `${node.id}: ${node.kind} is unsupported by the selected Engine` }));
  if (!selectedModel && questions.some((node: any) => node.enabled)) {
    diagnostics.unshift({ code: 'unavailable_engine_reference', message: 'System 1 Engine is unavailable for this graph' });
  }
  for (const node of nodes) {
    if (node.kind !== 'tool' || node.selectedCandidate) continue;
    if (!allowedTools.includes(node.toolId)) {
      diagnostics.push({ code: 'unavailable_tool_reference', message: `${node.id}: Tool ${node.toolId} is unavailable in this Agent` });
    }
  }
  return diagnostics;
}

function choiceContract(allowedTools: string[], defaults: Array<{ id: string; label: string }>, graphInfo: GraphInfo) {
  if (graphInfo.inspection) return { providerNeutral: { questions: graphInfo.inspection.questions.map(({ id, kind, prompt }) => ({ id, kind, prompt })) } };
  return {
    providerNeutral: {
      question: 'next_action',
      actions: allowedTools,
      defaults,
      terminal: ['send_tool_result', 'send_default_response', 'ask_user', 'blocked'],
    },
    wire: { endpoint: '/v1/systemone', questionKind: 'choice', state: 'trusted Agent instructions plus separate user and Tool observations' },
    normalization: { accepted: 'offered choice ID only' },
  };
}

function inspectEngineOperation(
  engine: z.infer<typeof EngineInspectionSchema>,
  index: number,
  total: number,
  allowedTools: string[],
  defaults: Array<{ id: string; label: string }>,
  graphInfo: GraphInfo,
) {
  return {
    operation: `engine:${index + 1}`,
    controller: 'generative' as const,
    engine,
    fallbackOn: index < total - 1 ? ['provider_error', 'unsupported_capability'] : [],
    onUnsupported: index < total - 1 ? ('skip' as const) : ('error' as const),
    source: 'agent' as const,
    limits: { timeoutMs: null, maxRetries: null, minConfidence: null },
    ...(engine.interactionKind === 'choice' ? choiceOperationFields(allowedTools, defaults, graphInfo) : genericOperationFields(engine.capabilities)),
  };
}

function choiceOperationFields(allowedTools: string[], defaults: Array<{ id: string; label: string }>, graphInfo: GraphInfo) {
  return {
    questionKind: 'choice' as const,
    capabilityScope: { allowed: allowedTools, denied: [], dynamicCatalog: true as const },
    argumentCoverage: { status: 'dynamic' as const, sources: ['tool_observation', 'validated_user_input'] },
    contractStatus: 'available' as const,
    contract: choiceContract(allowedTools, defaults, graphInfo),
    executionLimits: { maxSteps: graphInfo.maxSteps ?? 12, inputCheckpoint: true },
    status: graphInfo.diagnostics.length ? ('incompatible' as const) : ('compatible' as const),
    diagnostics: graphInfo.diagnostics,
  };
}

function genericOperationFields(capabilities: string[]) {
  return {
    questionKind: null,
    capabilityScope: { allowed: capabilities, denied: [], dynamicCatalog: true as const },
    argumentCoverage: { status: 'not_applicable' as const, sources: [] },
    contractStatus: 'not_applicable' as const,
    contractReason: 'engine_execution_uses_provider_contract',
    status: 'compatible' as const,
    diagnostics: [],
  };
}
