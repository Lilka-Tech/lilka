import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { CognitiveEngineCatalogService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-engine-catalog.service';
import { DECISION_OPERATION } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import type { DecisionDomain } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { ProjectRuntimeContextPolicyService } from '@/server/lilka/system-behaviors/application/services/project-runtime-context-policy.service';
import { RuntimeInspectionPort } from '@/server/shared/modules/runtime/runtime-inspection.port';
import { COGNITIVE_OPERATIONS, type CognitiveOperation } from '@/server/shared/types/cognitive-policy';

export const RuntimeInspectionSchema = z.object({
  controller: z.enum(['closed', 'generative']),
  effectivePolicyHash: z.string(),
  capabilitySetHash: z.string().nullable(),
  capabilitySetHashStatus: z.enum(['runtime_snapshot_required', 'available']),
  memoryRetrieval: z.boolean(),
  knowledgeRetrieval: z.boolean(),
  toolFilter: z.object({ denyAll: z.boolean().optional(), denied: z.array(z.string()).optional(), allowed: z.array(z.string()).optional() }).nullable(),
  hasSubagentRoute: z.boolean(),
  loopEngine: z.object({ kind: z.enum(['model', 'decision', 'acp', 'none']), ref: z.string().nullable() }),
  toolRoutingEngine: z.object({ kind: z.enum(['model', 'decision', 'acp', 'none']), ref: z.string().nullable() }),
  operations: z.array(
    z.object({
      operation: z.enum(COGNITIVE_OPERATIONS),
      controller: z.enum(['closed', 'generative']),
      engine: z.object({ kind: z.enum(['model', 'decision', 'acp']), ref: z.string(), name: z.string(), capabilities: z.array(z.string()) }).nullable(),
      questionKind: z.enum(['choice', 'score', 'noul']).nullable(),
      fallbackOn: z.array(z.string()),
      onUnsupported: z.enum(['error', 'skip']).nullable(),
      source: z.enum(['agent', 'project_default', 'project_restriction']).nullable(),
      capabilityScope: z.object({
        denyAll: z.boolean().optional(),
        allowed: z.array(z.string()),
        denied: z.array(z.string()),
        dynamicCatalog: z.literal(true),
      }),
      argumentCoverage: z.object({
        status: z.enum(['dynamic', 'not_applicable']),
        sources: z.array(z.string()),
        capabilities: z.array(z.unknown()).optional(),
      }),
      contract: z.unknown().optional(),
      contractStatus: z.enum(['available', 'not_applicable', 'unavailable']),
      contractReason: z.string().optional(),
      materialization: z.array(z.unknown()).optional(),
      executionLimits: z.unknown().optional(),
      completionProbabilityThreshold: z.number().optional(),
      limits: z.object({ timeoutMs: z.number().nullable(), maxRetries: z.number().nullable(), minConfidence: z.number().nullable() }),
      status: z.enum(['compatible', 'unavailable', 'incompatible', 'unconfigured']),
      diagnostics: z.array(z.object({ code: z.string(), message: z.string() })),
    }),
  ),
  compatibilityDiagnostics: z.array(z.object({ code: z.string(), operation: z.enum(COGNITIVE_OPERATIONS).optional(), message: z.string() })),
});

type InspectionInput = { agent: any; projectId: string; userPrompt?: string; selectedToolName?: string };
type Diagnostic = { code: string; operation?: CognitiveOperation; message: string };

function questionKindFor(operation: CognitiveOperation, controller: 'closed' | 'generative') {
  if (controller !== 'closed') return null;
  if (operation === 'memory_selection' || operation === 'knowledge_selection' || operation === 'context_selection') return 'score' as const;
  if (operation === 'reasoning' || operation === 'generation' || operation === 'coding' || operation === 'memory_write') return null;
  return 'choice' as const;
}

function diagnostic(error: unknown, code: string, operation?: CognitiveOperation): Diagnostic {
  return { code, ...(operation ? { operation } : {}), message: error instanceof Error ? error.message : String(error) };
}

function operationStatus(route: any, diagnostics: Diagnostic[], unavailableReason?: string) {
  if (!route?.engines.length) return 'unconfigured' as const;
  if (!diagnostics.length) return 'compatible' as const;
  return unavailableReason ? ('unavailable' as const) : ('incompatible' as const);
}

function missingContractView(operation: CognitiveOperation, engineRef: any) {
  if (!engineRef) return { questionKind: null, contractStatus: 'not_applicable' as const, contractReason: 'operation_unconfigured' };
  if (engineRef.kind !== 'decision')
    return { questionKind: null, contractStatus: 'not_applicable' as const, contractReason: 'generative_operation_has_no_system1_contract' };
  return { questionKind: questionKindFor(operation, 'closed'), contractStatus: 'unavailable' as const, contractReason: 'decision_contract_unavailable' };
}

function availableContractView(operation: CognitiveOperation, controller: 'closed' | 'generative', inspection: any, closedInspection: any) {
  return {
    questionKind: inspection.contract?.providerNeutral?.space?.questions?.[0]?.kind ?? questionKindFor(operation, controller),
    contractStatus: 'available' as const,
    contract: inspection.contract,
    materialization: inspection.materialization,
    executionLimits: closedInspection?.limits,
    completionProbabilityThreshold: operation === 'loop' ? closedInspection?.completionProbabilityThreshold : undefined,
  };
}

function contractView(operation: CognitiveOperation, controller: 'closed' | 'generative', engineRef: any, inspection: any, closedInspection: any) {
  return inspection ? availableContractView(operation, controller, inspection, closedInspection) : missingContractView(operation, engineRef);
}

function capabilityScope(policy: any) {
  const denyAll = policy.toolFilter?.denyAll ? { denyAll: true } : {};
  return { ...denyAll, allowed: policy.toolFilter?.allowed ?? [], denied: policy.toolFilter?.denied ?? [], dynamicCatalog: true as const };
}

function materializationSources(facts: any) {
  if (!facts?.materialization) return [];
  return [...new Set(facts.materialization.flatMap((item: any) => Object.values(item.arguments).map((argument: any) => argument.source)))];
}

function capabilityView(policy: any, route: any, facts: any) {
  return {
    capabilityScope: capabilityScope(policy),
    argumentCoverage: {
      status: route?.engines.length ? ('dynamic' as const) : ('not_applicable' as const),
      sources: materializationSources(facts),
      capabilities: facts?.materialization ?? [],
    },
  };
}

function operationDomain(operation: CognitiveOperation) {
  if (operation === 'context_selection') return 'knowledge_gate' as DecisionDomain;
  return Object.entries(DECISION_OPERATION).find(([, value]) => value === operation)?.[0] as DecisionDomain | undefined;
}

function engineView(engineRef: any, descriptor: any) {
  if (!engineRef) return null;
  return { kind: engineRef.kind, ref: engineRef.id, name: descriptor?.name ?? engineRef.id, capabilities: descriptor?.capabilities ?? [] };
}

function routeView(policy: any, operation: CognitiveOperation, route: any) {
  return { fallbackOn: route?.fallbackOn ?? [], onUnsupported: route?.onUnsupported ?? null, source: policy.provenance[`routes.${operation}`]?.source ?? null };
}

function limitsView(route: any) {
  if (!route) return { timeoutMs: null, maxRetries: null, minConfidence: null };
  return { timeoutMs: route.timeoutMs ?? null, maxRetries: route.maxRetries ?? null, minConfidence: route.minConfidence ?? null };
}

function diagnosticView(entries: Diagnostic[]) {
  return entries.map(({ code, message }) => ({ code, message }));
}

export class AgentRuntimeInspector {
  constructor(
    private readonly policyService: ProjectRuntimeContextPolicyService,
    private readonly catalogService: CognitiveEngineCatalogService,
    private readonly runtime?: RuntimeInspectionPort,
  ) {}

  async inspect(input: InspectionInput) {
    if (input.agent.scopeProjectId !== input.projectId) throw new TRPCError({ code: 'NOT_FOUND', message: 'Agent not found in project' });
    const [policy, summary, catalog] = await Promise.all([
      this.policyService.resolveEffectivePolicy(input.agent, input.projectId),
      this.policyService.resolveEffectivePolicySummary(input.agent, input.projectId),
      this.catalogService.list(),
    ]);
    const diagnostics: Diagnostic[] = [
      ...policy.compatibilityDiagnostics,
      ...(await this.catalogService.inspect(policy)).map((entry) => ({ code: entry.code, operation: entry.operation, message: entry.message })),
    ];
    const request = { agentId: input.agent.id, projectId: input.projectId, userPrompt: input.userPrompt ?? '' };
    const capabilityInspection = await this.tryInspection(() => this.runtime?.inspectCapabilities(request), diagnostics, 'capability_inspection_unavailable');
    const closedInspection =
      policy.controller === 'closed'
        ? await this.tryInspection(() => this.runtime?.inspectClosedSession(request), diagnostics, 'closed_inspection_unavailable', 'loop')
        : null;
    const facts = closedInspection ?? capabilityInspection;
    const descriptors = new Map(catalog.map((entry) => [`${entry.ref.kind}:${entry.ref.id}`, entry]));
    const operations = await Promise.all(
      COGNITIVE_OPERATIONS.map((operation) => this.inspectOperation({ input, policy, operation, facts, closedInspection, descriptors, diagnostics })),
    );
    return RuntimeInspectionSchema.parse({
      ...summary,
      effectivePolicyHash: policy.effectivePolicyHash,
      capabilitySetHash: facts?.capabilitySetHash ?? null,
      capabilitySetHashStatus: facts ? 'available' : 'runtime_snapshot_required',
      operations,
      compatibilityDiagnostics: diagnostics,
    });
  }

  private async tryInspection(call: () => Promise<any> | undefined, diagnostics: Diagnostic[], code: string, operation?: CognitiveOperation) {
    if (!this.runtime) return null;
    try {
      return await call();
    } catch (error) {
      diagnostics.push(diagnostic(error, code, operation));
      return null;
    }
  }

  private async inspectOperation(args: any) {
    const { input, policy, operation, facts, closedInspection, descriptors, diagnostics } = args;
    const route = policy.routes[operation];
    const engineRef = route?.engines[0];
    const descriptor = engineRef ? descriptors.get(`${engineRef.kind}:${engineRef.id}`) : undefined;
    const operationInspection = await this.resolveOperationInspection({ input, policy, operation, engineRef, facts, closedInspection, diagnostics });
    const operationDiagnostics = diagnostics.filter((entry: Diagnostic) => entry.operation === operation);
    return {
      operation,
      controller: policy.controller,
      engine: engineView(engineRef, descriptor),
      ...contractView(operation, policy.controller, engineRef, operationInspection, closedInspection),
      ...routeView(policy, operation, route),
      ...capabilityView(policy, route, facts),
      limits: limitsView(route),
      status: operationStatus(route, operationDiagnostics, descriptor?.unavailableReason),
      diagnostics: diagnosticView(operationDiagnostics),
    };
  }

  private async resolveOperationInspection(args: any) {
    const { input, policy, operation, engineRef, facts, closedInspection, diagnostics } = args;
    if (operation === 'loop') return closedInspection;
    const domain = operationDomain(operation);
    if (engineRef?.kind !== 'decision' || !domain || !facts?.state || !this.runtime) return null;
    try {
      return await this.runtime.inspectOperation({
        agent: { ...input.agent, cognitivePolicy: policy },
        domain,
        state: facts.state,
        selectedToolName: input.selectedToolName,
        operation,
      });
    } catch (error) {
      diagnostics.push(diagnostic(error, 'operation_contract_unavailable', operation));
      return null;
    }
  }
}
