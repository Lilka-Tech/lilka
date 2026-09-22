import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { RuntimeInspectionPort } from "@/server/shared/modules/runtime/runtime-inspection.port";

const EngineInspectionSchema = z.object({
  kind: z.enum(["model", "acp"]),
  ref: z.string(),
  name: z.string(),
  capabilities: z.array(z.string()),
});

const OperationInspectionSchema = z.object({
  operation: z.string(),
  controller: z.literal("generative"),
  engine: EngineInspectionSchema.nullable(),
  questionKind: z.null(),
  fallbackOn: z.array(z.string()),
  onUnsupported: z.enum(["error", "skip"]).nullable(),
  source: z.literal("agent").nullable(),
  capabilityScope: z.object({
    allowed: z.array(z.string()),
    denied: z.array(z.string()),
    dynamicCatalog: z.literal(true),
  }),
  argumentCoverage: z.object({
    status: z.enum(["dynamic", "not_applicable"]),
    sources: z.array(z.string()),
  }),
  contractStatus: z.enum(["available", "not_applicable", "unavailable"]),
  contractReason: z.string().optional(),
  limits: z.object({
    timeoutMs: z.number().nullable(),
    maxRetries: z.number().nullable(),
    minConfidence: z.number().nullable(),
  }),
  status: z.enum(["compatible", "unavailable", "incompatible", "unconfigured"]),
  diagnostics: z.array(z.object({ code: z.string(), message: z.string() })),
});

export const RuntimeInspectionSchema = z.object({
  controller: z.literal("generative"),
  effectivePolicyHash: z.string(),
  capabilitySetHash: z.string().nullable(),
  capabilitySetHashStatus: z.enum(["runtime_snapshot_required", "available"]),
  memoryRetrieval: z.boolean(),
  knowledgeRetrieval: z.boolean(),
  toolFilter: z.null(),
  hasSubagentRoute: z.boolean(),
  loopEngine: z.object({
    kind: z.enum(["model", "acp", "none"]),
    ref: z.string().nullable(),
  }),
  toolRoutingEngine: z.object({
    kind: z.enum(["model", "acp", "none"]),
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
        code: "NOT_FOUND",
        message: "Agent not found in project",
      });
    const engines = (input.agent.resolvedExecutionSequence ?? []).map(
      ({ type, id, entity }: any) => ({
        kind: type,
        ref: id,
        name: typeof entity?.name === "string" ? entity.name : id,
        capabilities: capabilities(type, entity),
      }),
    );
    const diagnostics: Array<{ code: string; message: string }> = [];
    let runtimeFacts: any = null;
    try {
      runtimeFacts = await this.runtime?.inspectCapabilities({
        agentId: input.agent.id,
        projectId: input.projectId,
      });
    } catch (error) {
      diagnostics.push({
        code: "runtime_inspection_unavailable",
        message: error instanceof Error ? error.message : String(error),
      });
    }
    const effectivePlanHash = hash(
      engines.map(({ kind, ref }: any) => ({ kind, ref })),
    );
    const primary = engines[0] ?? null;
    const operations = engines.map((engine: any, index: number) => ({
      operation: `engine:${index + 1}`,
      controller: "generative" as const,
      engine,
      questionKind: null,
      fallbackOn:
        index < engines.length - 1
          ? ["provider_error", "unsupported_capability"]
          : [],
      onUnsupported:
        index < engines.length - 1 ? ("skip" as const) : ("error" as const),
      source: "agent" as const,
      capabilityScope: {
        allowed: engine.capabilities,
        denied: [],
        dynamicCatalog: true as const,
      },
      argumentCoverage: { status: "not_applicable" as const, sources: [] },
      contractStatus: "not_applicable" as const,
      contractReason: "engine_execution_uses_provider_contract",
      limits: { timeoutMs: null, maxRetries: null, minConfidence: null },
      status: "compatible" as const,
      diagnostics: [],
    }));
    return RuntimeInspectionSchema.parse({
      controller: "generative",
      effectivePolicyHash: effectivePlanHash,
      capabilitySetHash:
        runtimeFacts?.capabilitySetHash ??
        hash(
          engines.map(({ kind, ref, capabilities }: any) => ({
            kind,
            ref,
            capabilities,
          })),
        ),
      capabilitySetHashStatus: "available",
      memoryRetrieval: Boolean(input.agent.injectMemoryContext),
      knowledgeRetrieval: Boolean(input.agent.injectKnowledgeContext),
      toolFilter: null,
      hasSubagentRoute: false,
      loopEngine: primary
        ? { kind: primary.kind, ref: primary.ref }
        : { kind: "none", ref: null },
      toolRoutingEngine: primary
        ? { kind: primary.kind, ref: primary.ref }
        : { kind: "none", ref: null },
      operations,
      compatibilityDiagnostics: diagnostics,
    });
  }
}

function capabilities(type: string, entity: any): string[] {
  if (type === "acp") return ["stream", "tools"];
  return [
    ...(entity?.supportsStreaming === false ? [] : ["stream"]),
    ...(entity?.supportsTools === false ? [] : ["tools"]),
  ];
}

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
