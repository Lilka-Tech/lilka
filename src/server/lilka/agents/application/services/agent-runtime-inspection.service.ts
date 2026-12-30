import { createHash } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import type { RuntimeInspectionPort } from '@/server/shared/modules/runtime/runtime-inspection.port';

const EngineInspectionSchema = z.object({
  kind: z.enum(['model', 'acp']),
  ref: z.string(),
  name: z.string(),
  capabilities: z.array(z.string()),
  interactionKind: z.enum(['generative', 'choice']),
});

const OperationInspectionSchema = z.object({
  operation: z.string(),
  controller: z.enum(['generative', 'decision']),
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
  controller: z.enum(['generative', 'decision']),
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
    const defaults = (input.agent.defaultResponses ?? []).map((response: { id: string; label: string }) => ({
      id: response.id,
      label: response.label,
    }));
    const isSystemOne = input.agent.cognitiveKind === AgentCognitiveKind.SYSTEM_1;
    const controller: 'generative' | 'decision' = isSystemOne ? 'decision' : 'generative';
    const operations = engines.map((engine: any, index: number) => inspectEngineOperation(engine, index, engines.length, allowedTools, defaults, isSystemOne));
    if (!isSystemOne && engines.some((engine: any) => engine.interactionKind === 'choice')) {
      diagnostics.push({
        code: 'system_one_removed',
        message: 'Choice/System 1 engines were removed; replace them with a generative model in the execution sequence.',
      });
    }
    if (isSystemOne && engines.some((engine: any) => engine.kind !== 'model' || engine.interactionKind !== 'choice')) {
      diagnostics.push({
        code: 'system_one_incompatible_engine',
        message: 'System 1 agents only support choice decision models.',
      });
    }
    return RuntimeInspectionSchema.parse({
      controller,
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
      knowledgeRetrieval: isSystemOne ? false : Boolean(input.agent.injectKnowledgeContext),
      toolFilter: null,
      hasSubagentRoute: isSystemOne ? false : (input.agent.toolCallPermissions ?? []).some((permission: any) => Boolean(permission.advisorAgent)),
      loopEngine: primary ? { kind: primary.kind, ref: primary.ref } : { kind: 'none', ref: null },
      toolRoutingEngine: primary ? { kind: primary.kind, ref: primary.ref } : { kind: 'none', ref: null },
      operations,
      compatibilityDiagnostics: diagnostics,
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

function inspectEngineOperation(
  engine: z.infer<typeof EngineInspectionSchema>,
  index: number,
  total: number,
  allowedTools: string[],
  _defaults: Array<{ id: string; label: string }>,
  isSystemOne: boolean,
) {
  if (isSystemOne) {
    const compatible = engine.kind === 'model' && engine.interactionKind === 'choice';
    return {
      operation: `engine:${index + 1}`,
      controller: 'decision' as const,
      engine,
      fallbackOn: index < total - 1 ? ['provider_error', 'unsupported_capability'] : [],
      onUnsupported: index < total - 1 ? ('skip' as const) : ('error' as const),
      source: 'agent' as const,
      limits: { timeoutMs: null, maxRetries: null, minConfidence: null },
      questionKind: compatible ? ('choice' as const) : null,
      capabilityScope: { allowed: allowedTools, denied: [], dynamicCatalog: true as const },
      argumentCoverage: { status: compatible ? ('dynamic' as const) : ('not_applicable' as const), sources: compatible ? ['exploration_packs'] : [] },
      contractStatus: compatible ? ('available' as const) : ('unavailable' as const),
      contractReason: compatible ? 'decision_exploration_dossier' : 'system_one_incompatible_engine',
      status: compatible ? ('compatible' as const) : ('incompatible' as const),
      diagnostics: compatible ? [] : [{ code: 'system_one_incompatible_engine', message: 'System 1 agents only support choice decision models.' }],
    };
  }
  if (engine.interactionKind === 'choice') {
    return {
      operation: `engine:${index + 1}`,
      controller: 'generative' as const,
      engine,
      fallbackOn: index < total - 1 ? ['provider_error', 'unsupported_capability'] : [],
      onUnsupported: index < total - 1 ? ('skip' as const) : ('error' as const),
      source: 'agent' as const,
      limits: { timeoutMs: null, maxRetries: null, minConfidence: null },
      questionKind: 'choice' as const,
      capabilityScope: { allowed: allowedTools, denied: [], dynamicCatalog: true as const },
      argumentCoverage: { status: 'dynamic' as const, sources: ['tool_observation', 'validated_user_input'] },
      contractStatus: 'unavailable' as const,
      contractReason: 'system_one_engine_removed',
      status: 'unavailable' as const,
      diagnostics: [{ code: 'system_one_removed', message: 'Choice/System 1 engine is no longer supported.' }],
    };
  }
  return {
    operation: `engine:${index + 1}`,
    controller: 'generative' as const,
    engine,
    fallbackOn: index < total - 1 ? ['provider_error', 'unsupported_capability'] : [],
    onUnsupported: index < total - 1 ? ('skip' as const) : ('error' as const),
    source: 'agent' as const,
    limits: { timeoutMs: null, maxRetries: null, minConfidence: null },
    questionKind: null,
    capabilityScope: { allowed: engine.capabilities, denied: [], dynamicCatalog: true as const },
    argumentCoverage: { status: 'not_applicable' as const, sources: [] },
    contractStatus: 'not_applicable' as const,
    contractReason: 'engine_execution_uses_provider_contract',
    status: 'compatible' as const,
    diagnostics: [],
  };
}
