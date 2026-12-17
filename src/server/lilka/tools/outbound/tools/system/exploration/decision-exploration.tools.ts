import { Injectable, Optional } from '@nestjs/common';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { ExplorationRunnerService } from '@/server/lilka/exploration/application/services/exploration-runner.service';
import type { ToolDefinition, ToolExecutionScope } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { EXPLORATION_DOMAINS, EXPLORATION_SELECTION_STRATEGIES, ExplorationRequestSchema } from '@/server/shared/types/decision-exploration';
import type { UUID } from '@/server/shared/types/uuid';

export const DECISION_EXPLORE_TOOL_NAME = 'decision_explore' as const;
export const EXPLORATION_TOOL_GROUP = 'exploration' as const;

function stripUndefined(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

function parseExploreToolInput(rawInput: Record<string, unknown>) {
  const budgetFields = stripUndefined({
    maxSteps: rawInput.maxSteps,
    stopConfidenceThreshold: rawInput.stopConfidenceThreshold,
  });
  return ExplorationRequestSchema.parse(
    stripUndefined({
      objective: rawInput.objective,
      domains: rawInput.domains,
      mcpServers: rawInput.mcpServers,
      hints: rawInput.hints,
      modelId: rawInput.modelId,
      beamWidth: rawInput.beamWidth,
      selectionStrategy: rawInput.selectionStrategy,
      budget: Object.keys(budgetFields).length > 0 ? budgetFields : undefined,
      outputFormat: rawInput.outputFormat,
    }),
  );
}

@Injectable()
export class DecisionExplorationToolsProvider {
  constructor(
    private readonly runner: ExplorationRunnerService,
    @Optional() private readonly agentRepository?: AgentRepository,
  ) {}

  build(): Record<string, ToolDefinition> {
    return {
      [DECISION_EXPLORE_TOOL_NAME]: {
        name: DECISION_EXPLORE_TOOL_NAME,
        description:
          'Delegate autonomous, 100% read-only codebase, Git diff/code-review, and MCP (e.g. Datadog logs/traces/monitors) exploration to a System 1 decision model (such as JEV). Exposes factorized parameters, directory trees, AST symbols, diff hunks, and MCP facets for parallel beam exploration and returns a compact, cited Evidence Dossier.',
        group: EXPLORATION_TOOL_GROUP,
        readOnly: true,
        persist: true,
        parametersSchema: {
          type: 'object',
          properties: {
            objective: {
              type: 'string',
              description: 'Concrete exploration objective (what to locate, investigate, trace, or review).',
            },
            domains: {
              type: 'array',
              items: { type: 'string', enum: [...EXPLORATION_DOMAINS] },
              description:
                'Exploration domains to activate (filesystem, code, git_review, mcp). Defaults to local packs plus mcp when the caller has MCP permissions.',
            },
            mcpServers: {
              type: 'array',
              items: { type: 'string' },
              description: 'Optional subset of caller-permitted MCP server names (e.g. ["datadog"]) to include in exploration.',
            },
            hints: {
              type: 'object',
              description: 'Optional grounded seed hints (paths, dirs, symbols, services, envs, terms, traceIds, endpoints) injected into the Entity Pool.',
              properties: {
                paths: { type: 'array', items: { type: 'string' } },
                dirs: { type: 'array', items: { type: 'string' } },
                symbols: { type: 'array', items: { type: 'string' } },
                services: { type: 'array', items: { type: 'string' } },
                envs: { type: 'array', items: { type: 'string' } },
                terms: { type: 'array', items: { type: 'string' } },
                traceIds: { type: 'array', items: { type: 'string' } },
                endpoints: { type: 'array', items: { type: 'string' } },
              },
            },
            modelId: {
              type: 'string',
              description: 'Optional explicit System 1 choice model ID or name (e.g. jev-latest). Defaults to project/catalog configured choice model.',
            },
            maxSteps: {
              type: 'integer',
              minimum: 1,
              maximum: 48,
              description: 'Maximum exploration decision steps (default 12).',
            },
            beamWidth: {
              type: 'integer',
              minimum: 1,
              maximum: 6,
              description: 'Maximum parallel Top-K branches expanded per turn via JEV probability distribution (default 3).',
            },
            selectionStrategy: {
              type: 'string',
              enum: [...EXPLORATION_SELECTION_STRATEGIES],
              description: 'Decision primitive strategy: choice (default), hybrid (choice + score_batch for multi-branch beam), noul_batch, or score_batch.',
            },
            stopConfidenceThreshold: {
              type: 'number',
              minimum: 0.4,
              maximum: 0.99,
              description: 'Optional early-stop confidence threshold for q_stop (default 0.78; ~0.58 recommended for local Laya).',
            },
            outputFormat: {
              type: 'string',
              enum: ['dossier_json', 'markdown'],
              description: 'Return structured Evidence Dossier JSON (default) or rendered Markdown report.',
            },
          },
          required: ['objective'],
        },
        execute: async (rawInput: Record<string, unknown>, abortSignal?: AbortSignal, scope?: ToolExecutionScope) => {
          const parsed = parseExploreToolInput(rawInput);
          const workspaceRoot = (await scope?.resolveWorkspaceRoot?.()) ?? scope?.workspacePath ?? null;
          const permittedMcpNames = await this.resolveCallerPermittedMcps(scope?.agentId);
          const dossier = await this.runner.run(parsed, {
            workspaceRoot,
            projectId: scope?.projectId ?? null,
            permittedMcpNames,
            signal: abortSignal,
          });
          if (parsed.outputFormat === 'markdown') return dossier.markdown;
          return {
            status: dossier.status,
            stopReason: dossier.stopReason,
            objective: dossier.objective,
            model: dossier.model,
            metrics: dossier.metrics,
            findings: dossier.findings,
            evidence: dossier.evidence,
            entityPoolStats: dossier.entityPoolStats,
            trace: dossier.trace,
            markdown: dossier.markdown,
          };
        },
      },
    };
  }

  private async resolveCallerPermittedMcps(agentId?: string | null): Promise<string[]> {
    if (!agentId || !this.agentRepository) return [];
    const agent = await this.agentRepository.findAgentById(agentId as UUID).catch(() => null);
    if (!agent?.toolCallPermissions) return [];
    return [
      ...new Set(
        agent.toolCallPermissions.flatMap((permission) =>
          (permission.kind === ToolCallPermissionKind.MCP || (!permission.kind && Boolean(permission.mcp))) && permission.mcp?.name
            ? [permission.mcp.name]
            : [],
        ),
      ),
    ];
  }
}
