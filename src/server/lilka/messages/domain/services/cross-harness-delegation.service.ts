import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { type ExecutionTargetRef, ExecutionTargetRefSchema } from '@/server/shared/types/execution-target.type';
import type { DomainToolSet, MessageStreamChunk, WorkspaceContext } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProcessManagerContract } from '../contracts/acp-process-manager.contract';
import { AcpStreamPort } from '../contracts/acp-stream.port';
import { AiContract } from '../contracts/ai.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { AcpWarmSessionService } from './acp-warm-session.service';
import { type AvailableExecutionTargetSummary, ExecutionTargetResolverService, type ResolvedExecutionTarget } from './execution-target-resolver.service';

const loadAiSdk = lazyModule(() => import('ai'));

export const CROSS_HARNESS_MAX_DEPTH = 3;
export const CROSS_HARNESS_MAX_CONCURRENT_ACP_CHILDREN = 3;

export type CrossHarnessDelegationContext = {
  callerAgent: AgentEntity;
  projectId?: UUID | null;
  conversationId?: UUID | null;
  workspaceContext?: WorkspaceContext;
  currentDepth?: number;
  maxDepth?: number;
  disableSelfDelegation?: boolean;
  abortSignal?: AbortSignal;
};

export type InlineDelegationResultPayload = {
  __lilka_render: 'inline_delegation';
  harnessLabel: string;
  modelLabel: string;
  status: 'completed' | 'error' | 'cancelled';
  prompt: string;
  resultText: string;
  durationMs: number;
  toolSteps: Array<{ name: string; status: 'done' | 'error' }>;
  error?: string;
};

/**
 * Orchestrates cross-harness and self-delegation across any configured Lilka
 * agent (custom or `ACP_DIRECT`), ACP harness+model (`cursor>gpt-astra-6.3`),
 * or LLM model+credential (including multi-account OAuth).
 *
 * All configured Lilka tooling is pre-approved (no interactive approval prompts).
 * Safety is enforced via hard depth bounds (`maxDepth = 3`), nested self-delegation
 * blocking on child workers (`allowNestedSelfDelegation = false`), idle ACP warm-session
 * eviction, and cascading AbortSignal cancellation.
 */
@Injectable()
export class CrossHarnessDelegationService {
  private activeChildAcpRuns = 0;

  constructor(
    @InjectPinoLogger(CrossHarnessDelegationService.name)
    private readonly logger: PinoLogger,
    private readonly targetResolver: ExecutionTargetResolverService,
    private readonly aiContract: AiContract,
    private readonly acpStream: AcpStreamPort,
    private readonly userSettings: UserSettingsContract,
    @Optional() private readonly acpWarmSession?: AcpWarmSessionService,
    @Optional() private readonly processManager?: AcpProcessManagerContract,
  ) {}

  listTargets(input?: { projectId?: string | null; query?: string }): Promise<AvailableExecutionTargetSummary[]> {
    return this.targetResolver.listAvailableTargets(input?.projectId, input?.query);
  }

  async delegate(
    input: {
      prompt: string;
      target: ExecutionTargetRef;
      allowNestedSelfDelegation?: boolean;
    },
    context: CrossHarnessDelegationContext,
  ): Promise<InlineDelegationResultPayload> {
    const startedAt = Date.now();
    const prompt = input.prompt.trim();
    if (!prompt) {
      throw new Error('DELEGATION_PROMPT_REQUIRED');
    }

    const currentDepth = context.currentDepth ?? 0;
    const maxDepth = Math.min(CROSS_HARNESS_MAX_DEPTH, context.maxDepth ?? CROSS_HARNESS_MAX_DEPTH);
    if (currentDepth >= maxDepth) {
      throw new Error(`DELEGATION_MAX_DEPTH: profundidade máxima (${maxDepth}) atingida.`);
    }

    const resolved = await this.targetResolver.resolve(input.target);
    const isSelf = this.isSameTargetAsCaller(context.callerAgent, resolved);
    if (isSelf && context.disableSelfDelegation) {
      throw new Error('SELF_DELEGATION_NESTING_BLOCKED: este worker já foi acionado via auto-delegação e deve executar a tarefa diretamente sem se rechamar.');
    }

    const nextDisableSelfDelegation = isSelf ? input.allowNestedSelfDelegation !== true : Boolean(context.disableSelfDelegation);
    const primary = resolved.entries[0];
    if (!primary) {
      throw new Error(`Destino "${resolved.displayLabel}" não possui motor executável.`);
    }

    const toolSteps: Array<{ name: string; status: 'done' | 'error' }> = [];
    let text = '';

    try {
      context.abortSignal?.throwIfAborted();
      const settings = await this.userSettings.getOrCreateDefault();

      if (primary.type === 'acp') {
        if (this.activeChildAcpRuns >= CROSS_HARNESS_MAX_CONCURRENT_ACP_CHILDREN) {
          throw new Error(`ACP_CHILD_CONCURRENCY_LIMIT: máximo de ${CROSS_HARNESS_MAX_CONCURRENT_ACP_CHILDREN} delegações ACP simultâneas atingido.`);
        }
        const snapshot = this.processManager?.getResourceSnapshot?.();
        if (snapshot && snapshot.active >= snapshot.limit - 1 && this.acpWarmSession) {
          await this.acpWarmSession.evictOneIdleSession();
        }
        this.activeChildAcpRuns += 1;
        try {
          const workerAgent = this.buildWorkerAgent(context.callerAgent, resolved, nextDisableSelfDelegation);
          const configOverrides: Record<string, string | boolean> | undefined = resolved.acpOptionsPatch
            ? Object.fromEntries(
                Object.entries(resolved.acpOptionsPatch).filter(
                  (entry): entry is [string, string | boolean] => typeof entry[1] === 'string' || typeof entry[1] === 'boolean',
                ),
              )
            : undefined;
          const stream = this.acpStream.generateStream({
            agent: { ...workerAgent, acpProvider: primary.entity },
            engine: { kind: 'acp', id: primary.entity.id },
            history: [],
            userPrompt: prompt,
            workspaceCwd: context.workspaceContext?.currentPath,
            configOverrides,
            acpCommand: primary.entity.command,
            acpArgs: primary.entity.args?.length ? JSON.stringify(primary.entity.args) : null,
            acpEnv: primary.entity.envData ? JSON.stringify(primary.entity.envData) : null,
            abortSignal: context.abortSignal,
            projectId: context.projectId ?? undefined,
            conversationId: context.conversationId ?? undefined,
            subagentExecutionContext: {
              currentDepth: currentDepth + 1,
              maxDepth,
              parentAgentId: context.callerAgent.id,
              projectId: context.projectId ?? undefined,
              workspaceRoot: context.workspaceContext?.currentPath,
              disableSelfDelegation: nextDisableSelfDelegation,
            },
          });

          const collected = await this.consumeStream(stream, toolSteps);
          text = collected;
        } finally {
          this.activeChildAcpRuns = Math.max(0, this.activeChildAcpRuns - 1);
        }
      } else {
        const model = primary.entity as ModelEntity;
        const workerAgent = this.buildWorkerAgent(context.callerAgent, resolved, nextDisableSelfDelegation);
        const stream = this.aiContract.generateStream({
          agent: { ...workerAgent, fallbackModels: [] },
          userSettings: settings,
          parsedPrompt: [{ type: 'text', text: prompt }],
          history: [],
          model,
          context: context.workspaceContext,
          projectId: context.projectId ?? undefined,
          conversationId: context.conversationId ?? undefined,
          agentId: workerAgent.id,
          abortSignal: context.abortSignal,
          subagentExecutionContext: {
            currentDepth: currentDepth + 1,
            maxDepth,
            parentAgentId: context.callerAgent.id,
            projectId: context.projectId ?? undefined,
            workspaceRoot: context.workspaceContext?.currentPath,
            disableSelfDelegation: nextDisableSelfDelegation,
          },
        });
        text = await this.consumeStream(stream, toolSteps);
      }

      return {
        __lilka_render: 'inline_delegation',
        harnessLabel: resolved.harnessLabel,
        modelLabel: resolved.modelLabel,
        status: 'completed',
        prompt,
        resultText: text.trim(),
        durationMs: Date.now() - startedAt,
        toolSteps,
      };
    } catch (error) {
      const aborted = Boolean(context.abortSignal?.aborted);
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Cross-harness delegation failed (${resolved.displayLabel}): ${message}`);
      return {
        __lilka_render: 'inline_delegation',
        harnessLabel: resolved.harnessLabel,
        modelLabel: resolved.modelLabel,
        status: aborted ? 'cancelled' : 'error',
        prompt,
        resultText: text.trim(),
        durationMs: Date.now() - startedAt,
        toolSteps,
        error: message,
      };
    }
  }

  async buildDelegationTools(context: CrossHarnessDelegationContext): Promise<DomainToolSet> {
    const { tool, jsonSchema } = await loadAiSdk();
    const tools: DomainToolSet = {};

    tools.list_execution_targets = tool({
      description:
        'List available Lilka agents, direct ACP harnesses, and @agent:model targets (e.g. @cursor:gpt-astra-6.3 or @dev:gpt-5 from the agent fallback/model catalog) available for delegate_task.',
      inputSchema: jsonSchema<{ query?: string }>({
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional filter query (e.g. "cursor", "gemini", "gpt-astra").' },
        },
        additionalProperties: false,
      }),
      execute: async (args: { query?: string }) => {
        const targets = await this.listTargets({ projectId: context.projectId, query: args.query });
        return { targets };
      },
    }) as never;

    tools.delegate_task = tool({
      description:
        'Delegate a task to any configured Lilka agent or @agent:model target (e.g. @cursor:gpt-astra-6.3 or @dev:gpt-5) — including delegating to your own agent/harness as a separate worker so you can review and validate its output. Pass the exact target object from <lilka-delegation-targets> or list_execution_targets.',
      inputSchema: jsonSchema<{ prompt: string; target: ExecutionTargetRef }>({
        type: 'object',
        properties: {
          prompt: { type: 'string', minLength: 1, maxLength: 60_000 },
          target: {
            type: 'object',
            description:
              'ExecutionTargetRef ({ kind: "acp", acpProviderId, modelSlug? } | { kind: "agent", agentId, modelSlug?, credentialId? } | { kind: "model", modelId, credentialId? })',
          },
        },
        required: ['prompt', 'target'],
        additionalProperties: false,
      }),
      execute: async (args: { prompt: string; target: ExecutionTargetRef }) => {
        const parsedTarget = ExecutionTargetRefSchema.parse(args.target);
        return this.delegate({ prompt: args.prompt, target: parsedTarget }, context);
      },
    }) as never;

    return tools;
  }

  private isSameTargetAsCaller(caller: AgentEntity, resolved: ResolvedExecutionTarget): boolean {
    if (resolved.targetAgent && resolved.targetAgent.id === caller.id) return true;
    const primary = resolved.entries[0];
    if (primary?.type === 'acp') {
      const callerAcpId = caller.acpProvider?.id ?? caller.executionSequence?.find((entry) => entry.type === 'acp')?.id;
      return Boolean(callerAcpId && callerAcpId === primary.id);
    }
    return false;
  }

  private buildWorkerAgent(caller: AgentEntity, resolved: ResolvedExecutionTarget, disableSelfDelegation: boolean): AgentEntity {
    const base = resolved.targetAgent ?? caller;
    const workerInstruction = disableSelfDelegation
      ? 'Você foi acionado como worker de execução para implementar/responder diretamente a tarefa solicitada. Não re-delegue esta tarefa de volta para si mesmo.'
      : undefined;
    const combinedSystemPrompt = [base.systemPrompt?.trim(), workerInstruction].filter(Boolean).join('\n\n') || null;
    return {
      ...base,
      type: resolved.entries[0]?.type === 'acp' ? (base.type === AgentType.ACP_DIRECT ? AgentType.ACP_DIRECT : AgentType.ACP) : base.type,
      systemPrompt: combinedSystemPrompt,
      resolvedExecutionSequence: resolved.entries,
      ...(resolved.acpOptionsPatch ? { acpOptions: { ...(base.acpOptions ?? {}), ...resolved.acpOptionsPatch } } : {}),
    };
  }

  private async consumeStream(
    stream: AsyncGenerator<MessageStreamChunk, unknown, unknown>,
    toolSteps: Array<{ name: string; status: 'done' | 'error' }>,
  ): Promise<string> {
    let text = '';
    let next = await stream.next();
    while (!next.done) {
      const chunk = next.value;
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        text += chunk.text;
      } else if (chunk.type === 'tool-result' && 'toolName' in chunk && typeof chunk.toolName === 'string') {
        toolSteps.push({ name: chunk.toolName, status: 'done' });
      } else if (chunk.type === 'tool-error' && 'toolName' in chunk && typeof chunk.toolName === 'string') {
        toolSteps.push({ name: chunk.toolName, status: 'error' });
      } else if (chunk.type === 'error' && 'error' in chunk) {
        throw chunk.error instanceof Error ? chunk.error : new Error(String(chunk.error));
      }
      next = await stream.next();
    }
    const finalResult = next.value as { text?: string } | undefined;
    if (!text.trim() && typeof finalResult?.text === 'string') {
      return finalResult.text;
    }
    return text;
  }
}
