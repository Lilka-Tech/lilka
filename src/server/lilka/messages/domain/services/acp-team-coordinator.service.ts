import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { NormalizedTeamStore } from './normalized-team-store';
import type { SubagentExecutionContext } from '../contracts/subagent-executor.contract';
import type { EngineRef } from '@/server/shared/types/execution-sequence';
import { childDeniedEngines, snapshotChildAgent } from '../../outbound/adapters/cognitive-child-stream';
import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource, In } from 'typeorm';
import { AcpDelegationSchemaMigrationSeed } from '@/server/lilka/acps/outbound/seed/acp-delegation-schema-migration.seed';
import { readNativeDelegationTarget } from '@/server/lilka/agents/domain/services/native-delegation-target';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type {
  ConversationMessageProvenance,
  MessageStreamChunk,
  StoredStreamPart,
  SubagentDeliveryReceipt,
} from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AiContract } from '../contracts/ai.contract';
import { AgentContract } from '../contracts/agent.contract';
import { SubagentMessageDispatcherContract } from '../contracts/subagent-message-dispatcher.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import { PersistedSubagentService } from './persisted-subagent.service';
import { SubagentDeliveryService } from './subagent-delivery.service';

export type AcpTeamWorker = {
  targetAgentId: UUID;
  prompt: string;
  name?: string;
  subagentId: UUID;
  state?: 'pending' | 'running' | 'completed' | 'failed';
  result?: Record<string, unknown>;
};
export type AcpTeamPlan = {
  version: 1;
  callerAgentId: UUID;
  parentConversationId: UUID;
  leaderConversationId: UUID;
  leaderTargetAgentId: UUID;
  leaderName?: string;
  objective: string;
  workers: AcpTeamWorker[];
  projectId: UUID;
  accountUserId: UUID;
  workspaceRoot?: string;
  ancestorDeniedEngines?: EngineRef[];
  maxDepth?: number;
  leaderDepth?: number;
  agentPath?: string[];
};
export type AcpTeamAccepted = SubagentDeliveryReceipt;
export type AcpTeamResult = SubagentDeliveryReceipt & {
  success: boolean;
  text: string;
  subagentId: string;
  conversationId: string;
  leaderSubagentId: string;
  conversationMessage: ConversationMessageProvenance;
  results: Record<string, unknown>[];
  error?: string;
};

class WorkerProcessingTimeout extends Error {
  constructor(readonly receipt: Record<string, unknown>) {
    super('ACP_TEAM_WORKER_PROCESSING_TIMEOUT');
  }
}

/** A durable native leader owns only its declared workers; tool calls use the normal dispatcher. */
@Injectable()
export class AcpTeamCoordinatorService {
  private readonly active = new Set<string>();
  private readonly targetIndexes = new WeakMap<AcpTeamPlan, Map<UUID, AcpTeamWorker[]>>();
  private readonly workerWaitMs = 300_000;
  constructor(
    private readonly db: DataSource,
    private readonly moduleRef: ModuleRef,
    private readonly settings: UserSettingsContract,
    private readonly agents: AgentContract,
    private readonly messages: MessagesRepository,
    private readonly children: PersistedSubagentService,
    private readonly deliveries: SubagentDeliveryService,
  ) {}

  private prepared?: Promise<void>;
  private prepare() {
    return (this.prepared ??= new AcpDelegationSchemaMigrationSeed(this.db).run());
  }
  private teamStore?: NormalizedTeamStore<AcpTeamPlan>;
  private get store() {
    return (this.teamStore ??= new NormalizedTeamStore<AcpTeamPlan>(this.db));
  }
  private async load(id: UUID): Promise<AcpTeamPlan | null> {
    await this.prepare();
    return this.store.load(id);
  }
  async isTeamConversation(id: UUID): Promise<boolean> {
    await this.prepare();
    return (await this.db.query('SELECT 1 FROM acp_subagent_team_plan WHERE leaderConversationId=? LIMIT 1', [id])).length > 0;
  }
  private async updateWorker(id: UUID, index: number, change: (worker: AcpTeamWorker) => void): Promise<void> {
    return this.store.updateWorker(id, index, change);
  }

  private async validate(plan: AcpTeamPlan, account?: UUID, signal?: AbortSignal, workerTargetId?: UUID): Promise<AgentEntity> {
    if (signal?.aborted) throw new Error('ACP_DELEGATION_CANCELLED');
    const settings = await this.settings.getOrCreateDefault();
    const principal = settings.activeAccountId ?? settings.id;
    if (principal !== plan.accountUserId || (account && account !== principal)) throw new Error('ACP_DELEGATION_PRINCIPAL_CHANGED');
    const parent = await this.db.getRepository(ConversationEntity).findOneByOrFail({ id: plan.parentConversationId });
    const project = await this.db.getRepository(ProjectEntity).findOneByOrFail({ id: plan.projectId });
    if (project.ownerId !== principal || parent.projectId !== plan.projectId || parent.targetId !== plan.callerAgentId)
      throw new Error('ACP_TEAM_PARENT_SCOPE_CHANGED');
    const caller = await this.db.getRepository(AgentEntity).findOneByOrFail({ id: plan.callerAgentId });
    if (caller.scopeProjectId !== plan.projectId) throw new Error('ACP_DELEGATION_CALLER_CHANGED');
    if ((plan.leaderDepth ?? 1) + 1 >= (plan.maxDepth ?? 3)) throw new Error('ACP_DELEGATION_MAX_DEPTH');
    const denied = childDeniedEngines(caller, plan.ancestorDeniedEngines);
    let index = this.targetIndexes.get(plan);
    if (!index) {
      index = new Map();
      for (const worker of plan.workers) {
        const entries = index.get(worker.targetAgentId) ?? [];
        entries.push(worker);
        index.set(worker.targetAgentId, entries);
      }
      this.targetIndexes.set(plan, index);
    }
    // Only immutable plan target structure is cached. Owner, grants and hydrated engines stay live per action.
    const checkedWorkers = workerTargetId ? (index.get(workerTargetId) ?? []) : plan.workers;
    if (workerTargetId && !checkedWorkers.length) throw new Error('ACP_TEAM_TASK_NOT_AUTHORIZED');
    const targets = [plan.leaderTargetAgentId, ...checkedWorkers.map((worker) => worker.targetAgentId)];
    const grants = await this.db.getRepository(ToolCallPermissionEntity).find({ where: { agentId: plan.callerAgentId, advisorAgentId: In(targets) } });
    const leaderGrants = await this.db
      .getRepository(ToolCallPermissionEntity)
      .find({ where: { agentId: plan.leaderTargetAgentId, advisorAgentId: In(checkedWorkers.map((worker) => worker.targetAgentId)) } });
    const grantedTargets = new Set(grants.filter((grant) => grant.kind === 'advisor').map((grant) => grant.advisorAgentId));
    const leaderGrantedTargets = new Set(leaderGrants.filter((grant) => grant.kind === 'advisor').map((grant) => grant.advisorAgentId));
    const effectiveTargets = new Map<string, AgentEntity>();
    for (const targetId of new Set(targets)) {
      if (!grantedTargets.has(targetId)) throw new Error('ACP_DELEGATION_NOT_GRANTED');
      const target = await readNativeDelegationTarget(this.db, targetId);
      if (!target || target.scopeProjectId !== plan.projectId || targetId === plan.callerAgentId || plan.agentPath?.includes(targetId))
        throw new Error('ACP_DELEGATION_TARGET_INVALID');
      const effective = snapshotChildAgent(await this.agents.queryAgentById(targetId), denied);
      effectiveTargets.set(targetId, effective);
      if (effective.resolvedExecutionSequence?.[0]?.type !== 'model') throw new Error('ACP_DELEGATION_TARGET_INVALID');
    }
    for (const worker of checkedWorkers) if (!leaderGrantedTargets.has(worker.targetAgentId)) throw new Error('ACP_TEAM_LEADER_WORKER_NOT_GRANTED');
    const leader = effectiveTargets.get(plan.leaderTargetAgentId)!;
    const engine = leader.resolvedExecutionSequence?.[0];
    if (engine?.type !== 'model' || !leader.model || leader.model.supportsTools !== true) throw new Error('ACP_TEAM_LEADER_TOOLS_REQUIRED');
    return leader;
  }

  async validatePlan(plan: AcpTeamPlan, signal?: AbortSignal): Promise<void> {
    await this.validate(plan, plan.accountUserId, signal);
  }

  async start(
    input: AcpTeamPlan & {
      generationRunId: UUID;
      abortSignal?: AbortSignal;
      emit?: (chunk: MessageStreamChunk) => void;
      onAccepted?: (accepted: AcpTeamAccepted) => Promise<void> | void;
    },
  ): Promise<AcpTeamResult> {
    const plan: AcpTeamPlan = {
      version: 1,
      callerAgentId: input.callerAgentId,
      parentConversationId: input.parentConversationId,
      leaderConversationId: input.leaderConversationId,
      leaderTargetAgentId: input.leaderTargetAgentId,
      leaderName: input.leaderName,
      objective: input.objective,
      workers: input.workers.map((worker) => ({ ...worker, state: 'pending' })),
      projectId: input.projectId,
      accountUserId: input.accountUserId,
      workspaceRoot: input.workspaceRoot,
      ancestorDeniedEngines: input.ancestorDeniedEngines,
      maxDepth: input.maxDepth,
      leaderDepth: input.leaderDepth,
      agentPath: input.agentPath,
    };
    await this.validate(plan, input.accountUserId, input.abortSignal);
    await this.prepare();
    await this.children.create({
      parentConversationId: plan.parentConversationId,
      targetAgentId: plan.leaderTargetAgentId,
      subagentId: plan.leaderConversationId,
      title: plan.leaderName,
      accountUserId: plan.accountUserId,
    });
    await runSerializedTransaction(this.db, async (manager) => {
      const [existing] = await manager.query('SELECT plan FROM acp_subagent_team_plan WHERE leaderConversationId=?', [plan.leaderConversationId]);
      if (existing) throw new Error('ACP_TEAM_PLAN_ALREADY_EXISTS');
      await manager.query('INSERT INTO acp_subagent_team_plan(leaderConversationId,plan) VALUES (?,?)', [plan.leaderConversationId, JSON.stringify(plan)]);
    });
    const claim = await this.deliveries.claimOperation({
      callerConversationId: plan.parentConversationId,
      subagentId: plan.leaderConversationId,
      accountUserId: plan.accountUserId,
      operationId: `${plan.leaderConversationId}:initial`,
      message: plan.objective,
      scopedCoordinator: true,
    });
    if (claim.mode !== 'execute' || !claim.receipt) throw new Error('ACP_TEAM_INITIAL_RECONCILIATION_REQUIRED');
    return this.run(plan, plan.objective, claim.generationRunId, input.abortSignal, input.emit, input.onAccepted, claim.receipt);
  }

  async continueTeam(input: {
    generationRunId?: UUID;
    resumedReceipt?: SubagentDeliveryReceipt;
    callerConversationId: UUID;
    subagentId: UUID;
    message: string;
    accountUserId?: UUID;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
    onAccepted?: (accepted: AcpTeamAccepted) => Promise<void> | void;
  }): Promise<AcpTeamResult> {
    const saved = await this.load(input.subagentId);
    if (!saved || saved.parentConversationId !== input.callerConversationId) throw new Error('ACP_SUBAGENT_NOT_AUTHORIZED');
    const caller = await this.db.getRepository(AgentEntity).findOneByOrFail({ id: saved.callerAgentId });
    const plan: AcpTeamPlan = {
      ...saved,
      ancestorDeniedEngines: childDeniedEngines(caller, [...(saved.ancestorDeniedEngines ?? []), ...(input.executionContext?.ancestorDeniedEngines ?? [])]),
      maxDepth: Math.min(saved.maxDepth ?? 3, input.executionContext?.maxDepth ?? 3),
      leaderDepth: input.executionContext?.currentDepth ?? saved.leaderDepth,
      agentPath: [...new Set([...(saved.agentPath ?? []), ...(input.executionContext?.agentPath ?? [])])],
    };
    await this.validate(plan, input.accountUserId, input.abortSignal);
    return this.run(plan, input.message, input.generationRunId ?? (randomUUID() as UUID), input.abortSignal, undefined, input.onAccepted, input.resumedReceipt);
  }

  private async run(
    plan: AcpTeamPlan,
    prompt: string,
    runId: UUID,
    abortSignal?: AbortSignal,
    emit?: (chunk: MessageStreamChunk) => void,
    onAccepted?: (accepted: AcpTeamAccepted) => Promise<void> | void,
    resumedReceipt?: SubagentDeliveryReceipt,
  ): Promise<AcpTeamResult> {
    if (this.active.has(plan.leaderConversationId)) throw new Error('ACP_TEAM_LEADER_BUSY');
    this.active.add(plan.leaderConversationId);
    const controller = new AbortController();
    const signal = abortSignal ? AbortSignal.any([abortSignal, controller.signal]) : controller.signal;
    let assistantText = '';
    let submitted: string | undefined;
    let submitting = false;
    const streamParts: StoredStreamPart[] = [];
    let delivery: SubagentDeliveryReceipt | undefined = resumedReceipt;
    const logicalTurnId = resumedReceipt?.receiptId ?? runId;
    let failure: unknown;
    let conversationMessage: ConversationMessageProvenance | undefined;
    const contextOwner = new ContextSourceOwner();
    const launched = new Map<number, Promise<Record<string, unknown>>>();
    const followups = new Set<Promise<Record<string, unknown>>>();
    const busyWorkers = new Set<number>();
    const trackFollowup = (operation: Promise<Record<string, unknown>>) => {
      followups.add(operation);
      void operation.finally(() => followups.delete(operation)).catch(() => undefined);
      return operation;
    };
    let assistantWritten = false;
    let preserveProcessingWorkers = false;
    let leaderStream: ReturnType<AiContract['generateStream']> | undefined;
    try {
      const leader = await this.validate(plan, plan.accountUserId, signal);
      const [parent, conversation] = await Promise.all([
        this.db.getRepository(ConversationEntity).findOneByOrFail({ id: plan.parentConversationId }),
        this.db.getRepository(ConversationEntity).findOneByOrFail({ id: plan.leaderConversationId }),
      ]);
      if (conversation.parentConversationId !== parent.id || conversation.targetId !== leader.id || conversation.projectId !== plan.projectId)
        throw new Error('ACP_SUBAGENT_NOT_AUTHORIZED');
      conversationMessage = resumedReceipt?.conversationMessage ?? {
        sourceConversationId: parent.id,
        sourceConversationTitle: parent.title?.trim() || parent.id,
        targetConversationId: conversation.id,
        targetConversationTitle: conversation.title,
        message: prompt,
      };
      const fullHistory = await this.messages.findContextHistoryByConversationId(conversation.id, contextOwner);
      const anchor = resumedReceipt ? fullHistory.findIndex((message) => message.id === resumedReceipt.messageId) : -1;
      const history = anchor >= 0 ? fullHistory.slice(0, anchor) : fullHistory;
      const user = resumedReceipt
        ? await this.messages.findContextMessageById(resumedReceipt.messageId as UUID, contextOwner)
        : await this.messages.createUserConversationMessage(conversation.id, [{ type: 'text', text: prompt }], plan.accountUserId, runId);
      if (!resumedReceipt) await this.messages.updateMessage(user.id, { providerMetadata: { conversationMessage } });
      delivery ??= await this.deliveries.accept({
        callerConversationId: parent.id,
        subagentId: conversation.id,
        messageId: user.id,
        generationRunId: runId,
        conversationMessage,
        accountUserId: plan.accountUserId,
      });
      await onAccepted?.(delivery);
      const { tool, jsonSchema } = await loadAiRuntime();
      const waitForWorker = async (initial: Record<string, unknown>, childId: UUID): Promise<Record<string, unknown>> => {
        let result = initial;
        const deadline = Date.now() + this.workerWaitMs;
        while (result.executionStatus === 'processing') {
          await this.validate(plan, plan.accountUserId, signal, plan.workers.find((worker) => worker.subagentId === childId)?.targetAgentId);
          if (Date.now() >= deadline) throw new WorkerProcessingTimeout(result);
          if (typeof result.receiptId !== 'string') throw new Error('ACP_TEAM_WORKER_RECEIPT_REQUIRED');
          await new Promise<void>((resolve, reject) => {
            const cancel = () => {
              clearTimeout(timer);
              reject(new Error('ACP_DELEGATION_CANCELLED'));
            };
            const timer = setTimeout(() => {
              signal.removeEventListener('abort', cancel);
              resolve();
            }, 500);
            signal.addEventListener('abort', cancel, { once: true });
            if (signal.aborted) cancel();
          });
          result = (await this.deliveries.inspect({
            callerConversationId: plan.leaderConversationId,
            subagentId: childId,
            receiptId: result.receiptId,
            accountUserId: plan.accountUserId,
          })) as unknown as Record<string, unknown>;
        }
        return result;
      };
      const launch = async (taskIndex: number, retryFailed = false): Promise<Record<string, unknown>> => {
        if (submitted !== undefined || submitting) throw new Error('ACP_TEAM_ALREADY_SUBMITTED');
        if (!Number.isInteger(taskIndex) || !plan.workers[taskIndex]) throw new Error('ACP_TEAM_TASK_NOT_AUTHORIZED');
        if (launched.has(taskIndex) && !retryFailed) return launched.get(taskIndex)!;
        if (busyWorkers.has(taskIndex)) throw new Error('ACP_TEAM_WORKER_BUSY');
        busyWorkers.add(taskIndex);
        const pending = (async () => {
          await this.validate(plan, plan.accountUserId, signal, plan.workers[taskIndex].targetAgentId);
          const saved = await this.store.loadWorker(plan.leaderConversationId, taskIndex);
          if (saved.state === 'completed' || (saved.state === 'failed' && !retryFailed)) return saved.result ?? { error: 'Worker has a final receipt' };
          if (saved.state === 'running') throw new Error('ACP_DELEGATION_RECONCILIATION_REQUIRED');
          await this.updateWorker(plan.leaderConversationId, taskIndex, (value) => {
            value.state = 'running';
          });
          const worker = plan.workers[taskIndex];
          let persistedChild: ConversationEntity | undefined;
          try {
            signal.throwIfAborted();
            const child = await this.children.create({
              parentConversationId: plan.leaderConversationId,
              targetAgentId: worker.targetAgentId,
              subagentId: worker.subagentId,
              title: worker.name,
              accountUserId: plan.accountUserId,
            });
            persistedChild = child;
            emit?.({ type: 'subagent-start', subagentId: child.id, depth: (plan.leaderDepth ?? 1) + 1, role: child.title });
            const dispatcher = this.moduleRef.get(SubagentMessageDispatcherContract, { strict: false });
            signal.throwIfAborted();
            const accepted = await dispatcher.dispatch({
              callerConversationId: plan.leaderConversationId,
              subagentId: child.id,
              message: worker.prompt,
              operationId: `${plan.leaderConversationId}:initial:${worker.subagentId}`,
              retryFailed,
              accountUserId: plan.accountUserId,
              abortSignal: signal,
              executionContext: {
                admissionTeamId: plan.leaderConversationId,
                currentDepth: (plan.leaderDepth ?? 1) + 1,
                maxDepth: plan.maxDepth ?? 3,
                ancestorDeniedEngines: plan.ancestorDeniedEngines,
                agentPath: [...new Set([...(plan.agentPath ?? []), plan.callerAgentId, leader.id])],
                parentAgentId: leader.id,
                projectId: plan.projectId,
                workspaceRoot: plan.workspaceRoot,
              },
              onAccepted: async (receipt) => {
                await this.updateWorker(plan.leaderConversationId, taskIndex, (value) => {
                  value.result = { ...receipt, targetAgentId: worker.targetAgentId };
                });
              },
            });
            const result = await waitForWorker(accepted as unknown as Record<string, unknown>, child.id);
            await this.validate(plan, plan.accountUserId, signal, worker.targetAgentId);
            const executionStatus = (result as { executionStatus?: string }).executionStatus;
            const success = !executionStatus || executionStatus === 'completed';
            const receipt = { ...result, targetAgentId: worker.targetAgentId, subagentId: child.id, conversationId: child.id, success };
            await this.updateWorker(plan.leaderConversationId, taskIndex, (value) => {
              value.state = success ? 'completed' : 'failed';
              value.result = receipt;
            });
            emit?.(
              success
                ? { type: 'subagent-done', subagentId: child.id, depth: (plan.leaderDepth ?? 1) + 1, result: String(result.text || '') }
                : {
                    type: 'subagent-error',
                    subagentId: child.id,
                    depth: (plan.leaderDepth ?? 1) + 1,
                    error: String(result.error || 'Worker execution failed'),
                  },
            );
            return receipt;
          } catch (error) {
            if (persistedChild)
              emit?.({
                type: 'subagent-error',
                subagentId: persistedChild.id,
                depth: (plan.leaderDepth ?? 1) + 1,
                error: error instanceof Error ? error.message : String(error),
              });
            const stillProcessing = error instanceof WorkerProcessingTimeout;
            const receipt = {
              ...(stillProcessing ? error.receipt : {}),
              success: false,
              targetAgentId: worker.targetAgentId,
              ...(persistedChild ? { subagentId: persistedChild.id, conversationId: persistedChild.id } : {}),
              ...(stillProcessing ? { coordinationError: error.message } : { error: error instanceof Error ? error.message : String(error) }),
            };
            await this.updateWorker(plan.leaderConversationId, taskIndex, (value) => {
              value.state = stillProcessing ? 'running' : 'failed';
              value.result = receipt;
            });
            return receipt;
          }
        })();
        void pending.finally(() => busyWorkers.delete(taskIndex)).catch(() => undefined);
        launched.set(taskIndex, pending);
        return pending;
      };
      const buildTools = async () => {
        await this.validate(plan, plan.accountUserId, signal);
        return {
          spawn_subagent: tool({
            description: `Delegate a declared worker task. Task indices: ${plan.workers.map((worker, index) => `${index}: ${worker.name || worker.targetAgentId} — ${worker.prompt}`).join('; ')}. Each task sends its declared prompt unchanged and creates one durable child chat, at most once. You may choose task order and parallel calls; use message_subagent for later refinements.`,
            inputSchema: jsonSchema<{ taskIndex: number; retryFailed?: boolean }>({
              type: 'object',
              properties: { taskIndex: { type: 'integer', minimum: 0, maximum: plan.workers.length - 1 }, retryFailed: { type: 'boolean' } },
              required: ['taskIndex'],
              additionalProperties: false,
            }),
            execute: async (args) => {
              if (Object.keys(args).some((key) => key !== 'taskIndex' && key !== 'retryFailed')) throw new Error('ACP_TEAM_TASK_OVERRIDE_FORBIDDEN');
              return launch(args.taskIndex, args.retryFailed);
            },
          }),
          message_subagent: tool({
            description:
              'Send a follow-up to a direct worker. Repeated identical sends in this leader turn replay one durable operation. For a new intentional identical send specify a new operationId; to retry a failed receipt reuse its operationId with retryFailed=true. Processing receipts must be inspected, not resent.',
            inputSchema: jsonSchema<{ subagentId: string; message: string; operationId?: string; retryFailed?: boolean }>({
              type: 'object',
              properties: {
                subagentId: { type: 'string' },
                message: { type: 'string', minLength: 1, maxLength: 12000 },
                operationId: { type: 'string', minLength: 1, maxLength: 512 },
                retryFailed: { type: 'boolean' },
              },
              required: ['subagentId', 'message'],
              additionalProperties: false,
            }),
            execute: (args) => {
              if (submitted !== undefined || submitting) return Promise.reject(new Error('ACP_TEAM_ALREADY_SUBMITTED'));
              const index = plan.workers.findIndex((worker) => worker.subagentId === args.subagentId);
              if (index < 0) return Promise.reject(new Error('ACP_SUBAGENT_NOT_AUTHORIZED'));
              if (busyWorkers.has(index)) return Promise.reject(new Error('ACP_TEAM_WORKER_BUSY'));
              busyWorkers.add(index);
              const operation = (async () => {
                await this.validate(plan, plan.accountUserId, signal, plan.workers[index].targetAgentId);
                const saved = await this.store.loadWorker(plan.leaderConversationId, index);
                if (saved?.state === 'running') throw new Error('ACP_TEAM_WORKER_BUSY');
                const child = await this.db.getRepository(ConversationEntity).findOneByOrFail({ id: args.subagentId as UUID });
                if (
                  child.parentConversationId !== plan.leaderConversationId ||
                  child.targetId !== plan.workers[index].targetAgentId ||
                  child.projectId !== plan.projectId
                )
                  throw new Error('ACP_SUBAGENT_NOT_AUTHORIZED');
                await this.updateWorker(plan.leaderConversationId, index, (value) => {
                  value.state = 'running';
                  value.result = undefined;
                });
                try {
                  signal.throwIfAborted();
                  const accepted = await this.moduleRef.get(SubagentMessageDispatcherContract, { strict: false }).dispatch({
                    callerConversationId: plan.leaderConversationId,
                    subagentId: child.id,
                    message: args.message,
                    operationId: args.operationId ?? `${logicalTurnId}:follow:${child.id}:${createHash('sha256').update(args.message.trim()).digest('hex')}`,
                    retryFailed: args.retryFailed,
                    abortSignal: signal,
                    accountUserId: plan.accountUserId,
                    executionContext: {
                      admissionTeamId: plan.leaderConversationId,
                      currentDepth: (plan.leaderDepth ?? 1) + 1,
                      maxDepth: plan.maxDepth ?? 3,
                      ancestorDeniedEngines: plan.ancestorDeniedEngines,
                      agentPath: [...new Set([...(plan.agentPath ?? []), plan.callerAgentId, leader.id])],
                      parentAgentId: leader.id,
                      projectId: plan.projectId,
                      workspaceRoot: plan.workspaceRoot,
                    },
                    onAccepted: async (receipt) => {
                      await this.updateWorker(plan.leaderConversationId, index, (value) => {
                        value.result = { ...receipt, targetAgentId: child.targetId };
                      });
                    },
                  });
                  const result = await waitForWorker(accepted as unknown as Record<string, unknown>, child.id);
                  const receipt = {
                    ...result,
                    targetAgentId: child.targetId,
                    subagentId: child.id,
                    conversationId: child.id,
                    success: !result.executionStatus || result.executionStatus === 'completed',
                  };
                  await this.updateWorker(plan.leaderConversationId, index, (value) => {
                    value.state = receipt.success ? 'completed' : 'failed';
                    value.result = receipt;
                  });
                  return receipt;
                } catch (error) {
                  const current = await this.store.loadWorker(plan.leaderConversationId, index);
                  const known = error instanceof WorkerProcessingTimeout ? error.receipt : current.result;
                  const processing = known?.executionStatus === 'processing';
                  const receipt = {
                    ...known,
                    success: false,
                    targetAgentId: child.targetId,
                    subagentId: child.id,
                    conversationId: child.id,
                    ...(processing
                      ? { coordinationError: error instanceof Error ? error.message : String(error) }
                      : { error: error instanceof Error ? error.message : String(error) }),
                  };
                  await this.updateWorker(plan.leaderConversationId, index, (value) => {
                    value.state = processing ? 'running' : 'failed';
                    value.result = receipt;
                  });
                  return receipt;
                }
              })();
              void operation.finally(() => busyWorkers.delete(index)).catch(() => undefined);
              return trackFollowup(operation);
            },
          }),
          inspect_subagent_delivery: tool({
            description: 'Inspect a delivery receipt for one of your own direct workers.',
            inputSchema: jsonSchema<{ subagentId: string; receiptId: string }>({
              type: 'object',
              properties: { subagentId: { type: 'string' }, receiptId: { type: 'string' } },
              required: ['subagentId', 'receiptId'],
              additionalProperties: false,
            }),
            execute: async (args) => {
              const requestedWorker = plan.workers.find((worker) => worker.subagentId === args.subagentId);
              if (!requestedWorker) throw new Error('ACP_SUBAGENT_NOT_AUTHORIZED');
              await this.validate(plan, plan.accountUserId, signal, requestedWorker.targetAgentId);
              const receipt = await this.deliveries.inspect({
                callerConversationId: plan.leaderConversationId,
                subagentId: args.subagentId as UUID,
                receiptId: args.receiptId,
                accountUserId: plan.accountUserId,
              });
              const index = plan.workers.findIndex((worker) => worker.subagentId === args.subagentId);
              await this.updateWorker(plan.leaderConversationId, index, (value) => {
                if (value.result?.receiptId !== receipt.receiptId) return;
                const previousStatus = value.result.executionStatus;
                if (previousStatus && previousStatus !== 'processing') {
                  if (receipt.executionStatus === 'processing') return;
                  if (receipt.executionStatus !== previousStatus) throw new Error('ACP_TEAM_RECEIPT_OUTCOME_CONFLICT');
                }
                value.state = receipt.executionStatus === 'processing' ? 'running' : receipt.executionStatus === 'completed' ? 'completed' : 'failed';
                value.result = { ...receipt, success: receipt.executionStatus === 'completed', targetAgentId: plan.workers[index].targetAgentId };
              });
              return receipt;
            },
          }),
          submit_result: tool({
            description: 'Submit your final synthesis after inspecting all workers. Never invent a worker result.',
            inputSchema: jsonSchema<{ result: string }>({
              type: 'object',
              properties: { result: { type: 'string', minLength: 1 } },
              required: ['result'],
              additionalProperties: false,
            }),
            execute: async (args) => {
              if (submitting) throw new Error('ACP_TEAM_ALREADY_SUBMITTED');
              submitting = true;
              try {
                await this.validate(plan, plan.accountUserId, signal);
                await Promise.allSettled([...launched.values(), ...followups]);
                const current = await this.load(plan.leaderConversationId);
                if (!current || current.workers.some((worker) => worker.state !== 'completed')) throw new Error('ACP_TEAM_RESULTS_NOT_READY');
                await this.validate(plan, plan.accountUserId, signal);
                submitted = args.result;
                return { accepted: true };
              } finally {
                submitting = false;
              }
            },
          }),
        };
      };
      const settings = await this.settings.getOrCreateDefault();
      const stream = leaderStream = this.moduleRef
        .get(AiContract, { strict: false })
        .generateStream({
          agent: {
            ...leader,
            systemPrompt: `${leader.systemPrompt || ''}\nYou coordinate this durable team. For tasks not yet created, delegate with spawn_subagent taskIndex. For existing workers use message_subagent with their persisted IDs; do not spawn them again. If a worker is still processing, inspect_subagent_delivery with its receiptId before sending new work. Use only your direct worker chats. Inspect the actual results and provide a final synthesis; do not replace delegation with prose.\nObjective: ${plan.objective}\nDeclared workers: ${JSON.stringify((await this.load(plan.leaderConversationId))?.workers.map((worker, taskIndex) => ({ taskIndex, name: worker.name, subagentId: worker.subagentId, state: worker.state, receiptId: worker.result?.receiptId, executionStatus: worker.result?.executionStatus })))}`,
          },
          model: leader.model!,
          userSettings: settings,
          history,
          parsedPrompt: [{ type: 'text', text: prompt }],
          projectId: plan.projectId,
          conversationId: plan.leaderConversationId,
          generationRunId: runId,
          userProfileId: plan.accountUserId,
          agentId: leader.id,
          context: plan.workspaceRoot ? { currentPath: plan.workspaceRoot } : undefined,
          abortSignal: signal,
          subagentExecutionContext: { admissionTeamId: plan.leaderConversationId },
          childExecution: {
            depth: plan.leaderDepth ?? 1,
            maxDepth: plan.maxDepth ?? 3,
            maxToolSteps: 8,
            stopAfterAcceptedSubmit: true,
            maxOutputTokens: 6000,
            role: 'team-leader',
            parentAgentId: plan.callerAgentId,
            childId: plan.leaderConversationId,
            policySource: 'own',
            delegation: 'caller',
            buildTools,
            ancestorDeniedEngines: plan.ancestorDeniedEngines ?? [],
            agentPath: [...new Set([...(plan.agentPath ?? []), plan.callerAgentId, leader.id])],
          },
        });
      emit?.({ type: 'subagent-start', subagentId: conversation.id, depth: plan.leaderDepth ?? 1, role: conversation.title });
      let next = await stream.next();
      while (!next.done) {
        const chunk = next.value;
        streamParts.push(chunk as StoredStreamPart);
        if (chunk.type === 'text-delta') {
          assistantText += chunk.text;
          emit?.({ type: 'subagent-text-delta', subagentId: conversation.id, depth: plan.leaderDepth ?? 1, text: chunk.text });
        } else if (chunk.type === 'tool-call') {
          emit?.({
            type: 'subagent-tool-call',
            subagentId: conversation.id,
            depth: plan.leaderDepth ?? 1,
            toolName: chunk.toolName || 'tool',
            args: chunk.input,
          });
        }
        if (
          submitted !== undefined &&
          chunk.type === 'tool-result' &&
          chunk.toolName === 'submit_result' &&
          chunk.output &&
          typeof chunk.output === 'object' &&
          (chunk.output as { accepted?: unknown }).accepted === true &&
          streamParts.some((part) => part.type === 'tool-call' && part.toolName === 'submit_result' && part.toolCallId === chunk.toolCallId)
        ) {
          // The accepted tool result is terminal. Keep prior journal usage, but do not request a final model step just for aggregate usage.
          const final = { text: submitted, streamParts: [], finishReason: 'stop' };
          await stream.return(final).catch(() => undefined);
          next = { done: true, value: final };
          break;
        }
        next = await stream.next();
      }
      assistantText = submitted ?? next.value.text ?? assistantText;
      await Promise.allSettled([...launched.values(), ...followups]);
      await this.validate(plan, plan.accountUserId, signal);
      const completed = (await this.load(plan.leaderConversationId))!;
      if (completed.workers.some((worker) => worker.state === 'running' && worker.result?.executionStatus === 'processing' && worker.result?.coordinationError))
        throw new Error('ACP_TEAM_COORDINATION_PENDING');
      if (completed.workers.some((worker) => worker.state !== 'completed')) throw new Error('ACP_TEAM_WORKERS_NOT_COMPLETED');
      if (!assistantText.trim()) throw new Error('ACP_TEAM_SYNTHESIS_MISSING');
      await this.messages.createAssistantConversationMessage(
        conversation.id,
        { text: assistantText, streamParts, usage: next.value.usage, finishReason: next.value.finishReason, providerMetadata: next.value.providerMetadata },
        plan.accountUserId,
        runId,
      );
      assistantWritten = true;
      emit?.({ type: 'subagent-done', subagentId: conversation.id, depth: plan.leaderDepth ?? 1, result: assistantText });
      delivery = await this.deliveries.finish(delivery!, { text: assistantText });
      return {
        ...delivery,
        success: true,
        text: assistantText,
        subagentId: conversation.id,
        conversationId: conversation.id,
        leaderSubagentId: conversation.id,
        conversationMessage,
        results: completed.workers.map((worker) => worker.result ?? {}),
      };
    } catch (error) {
      failure = error;
      const waiting = await this.load(plan.leaderConversationId);
      preserveProcessingWorkers =
        error instanceof Error &&
        ['ACP_TEAM_COORDINATION_PENDING', 'ACP_TEAM_RESULTS_NOT_READY'].includes(error.message) &&
        Boolean(
          waiting?.workers.some((worker) => worker.state === 'running' && worker.result?.executionStatus === 'processing' && worker.result?.coordinationError),
        );
      if (!preserveProcessingWorkers) controller.abort();
      await Promise.allSettled([...launched.values(), ...followups]);
      if (conversationMessage && !assistantWritten) {
        const message = await this.messages.createAssistantConversationMessage(
          plan.leaderConversationId,
          { text: assistantText, streamParts, finishReason: 'error' },
          plan.accountUserId,
          runId,
        );
        await this.messages.updateMessage(message.id, { lifecycleStatus: abortSignal?.aborted ? 'cancelled' : 'failed' });
      }
      emit?.({
        type: 'subagent-error',
        subagentId: plan.leaderConversationId,
        depth: plan.leaderDepth ?? 1,
        error: error instanceof Error ? error.message : String(error),
      });
      const current = await this.load(plan.leaderConversationId);
      if (!conversationMessage || !delivery) throw error;
      delivery = await this.deliveries.finish(delivery, {
        text: assistantText,
        error: failure instanceof Error ? failure.message : String(failure),
        cancelled: abortSignal?.aborted,
      });
      return {
        ...delivery,
        success: false,
        text: assistantText,
        error: failure instanceof Error ? failure.message : String(failure),
        subagentId: plan.leaderConversationId,
        conversationId: plan.leaderConversationId,
        leaderSubagentId: plan.leaderConversationId,
        conversationMessage,
        results: current?.workers.map((worker) => worker.result ?? {}) ?? [],
      };
    } finally {
      if (!preserveProcessingWorkers) controller.abort();
      try {
        if (leaderStream?.return) await leaderStream.return(undefined as never);
      } catch (cleanupError) {
        if (!failure) throw cleanupError;
        // Preserve the original receiver/provider error, but await the actual
        // provider cleanup before any retained context credit is released.
      } finally {
        this.active.delete(plan.leaderConversationId);
        const retainedConsumers = [...launched.values(), ...followups];
        if (retainedConsumers.length) void Promise.allSettled(retainedConsumers).then(() => contextOwner.close());
        else contextOwner.close();
      }
    }
  }
}
