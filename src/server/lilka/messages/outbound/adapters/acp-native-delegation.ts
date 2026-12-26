import { createHash, randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { activeAcpDelegationInvocations } from '@/server/lilka/acps/domain/services/acp-delegation-active';
import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { readNativeDelegationTarget } from '@/server/lilka/agents/domain/services/native-delegation-target';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import type { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { advisorToolNameWithId } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { acpNativeDelegationSchemas, hasPersistedNativeDelegationEngine } from '@/server/shared/types/acp-native-delegation';
import { resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { DomainToolSet, MessageStreamChunk, SubagentDeliveryReceipt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import type { SubagentExecutionContext } from '../../domain/contracts/subagent-executor.contract';
import type { SubagentMessageDispatcherContract } from '../../domain/contracts/subagent-message-dispatcher.contract';
import type { UserSettingsContract } from '../../domain/contracts/user-settings.contract';
import type { AcpTeamCoordinatorService, AcpTeamPlan, AcpTeamResult } from '../../domain/services/acp-team-coordinator.service';
import type { CrossHarnessDelegationService } from '../../domain/services/cross-harness-delegation.service';

export interface AcpDelegationScope {
  projectId?: string;
  conversationId?: string;
  taskId?: string;
  generationRunId?: string;
  memoryPrincipal?: string | null;
  workspaceRoot?: string;
  abortSignal?: AbortSignal;
  ancestry?: SubagentExecutionContext;
}
type Job = { targetAgentId: string; prompt: string; name?: string };
type TeamSelection = { leaderTargetAgentId: string; leaderName?: string; objective?: string };
export interface PersistedSubagentCreator {
  create(input: { parentConversationId: UUID; targetAgentId: UUID; title?: string; subagentId?: UUID; accountUserId?: UUID }): Promise<ConversationEntity>;
}

/** ACP delegates to persisted, explicitly granted agents, never an invented parent ModelEntity. */
export class AcpNativeDelegation {
  private readonly pending = new Map<string, Promise<unknown>>();
  constructor(
    private readonly db: DataSource,
    private readonly advisor: AdvisorExecutorContract,
    private readonly settings: UserSettingsContract,
    private readonly caller: AgentEntity,
    private readonly resolvePermissions: () => Promise<ToolCallPermissionEntity[]>,
    private readonly emit?: (event: MessageStreamChunk) => void,
    private readonly traces?: ExecutionTraceService,
    private readonly messageDispatcher?: SubagentMessageDispatcherContract,
    private readonly persistedSubagents?: PersistedSubagentCreator,
    private readonly teamCoordinator?: AcpTeamCoordinatorService,
    private readonly crossHarness?: CrossHarnessDelegationService,
  ) {}

  async tools(scope: AcpDelegationScope): Promise<DomainToolSet> {
    if (!scope.projectId || !scope.generationRunId) return {};
    const project = await this.db.getRepository(ProjectEntity).findOneBy({ id: scope.projectId as never });
    if (!project?.ownerId || (scope.memoryPrincipal && project.ownerId !== scope.memoryPrincipal)) return {};
    const permissions = await this.resolvePermissions();
    const targets = [] as AgentEntity[];
    for (const permission of permissions.filter((p) => p.kind === 'advisor' && p.advisorAgentId)) {
      const target = await readNativeDelegationTarget(this.db, permission.advisorAgentId!);
      if (target && target.id !== this.caller.id && target.scopeProjectId === scope.projectId && hasPersistedNativeDelegationEngine(target))
        targets.push(target);
    }
    const { tool, jsonSchema } = await loadAiRuntime();
    const targetIds = targets.map((target) => target.id);
    const schemas = acpNativeDelegationSchemas(targetIds);
    const result: DomainToolSet = {};
    result.inspect_delegation = tool({
      description:
        'Inspect only this caller/run receipt metadata. Never executes, closes, retries or changes a delegation. Unknown outcomes can only be closed explicitly in the human administration UI.',
      inputSchema: jsonSchema<any>({
        type: 'object',
        properties: { invocationId: { type: 'string', format: 'uuid' } },
        required: ['invocationId'],
        additionalProperties: false,
      }),
      execute: (args) => this.inspect(args.invocationId, scope),
    }) as never;
    if (this.crossHarness) {
      const crossHarnessTools = await this.crossHarness.buildDelegationTools({
        callerAgent: this.caller,
        projectId: scope.projectId as UUID | undefined,
        conversationId: scope.conversationId as UUID | undefined,
        workspaceContext: scope.workspaceRoot ? { currentPath: scope.workspaceRoot } : undefined,
        currentDepth: scope.ancestry?.currentDepth ?? 0,
        maxDepth: scope.ancestry?.maxDepth ?? 3,
        disableSelfDelegation: scope.ancestry?.disableSelfDelegation,
        abortSignal: scope.abortSignal,
      });
      Object.assign(result, crossHarnessTools);
    }
    if (!targets.length) return result;
    if (this.messageDispatcher && scope.conversationId)
      result.message_subagent = tool({
        description:
          'Send a message to your direct child chat using an explicitly granted native agent. deliveryStatus=received confirms persistence; executionStatus=processing means its response is still running. Use inspect_subagent_delivery with receiptId to inspect completion. Repeated identical sends in one turn reuse the same operation; specify a new operationId for an intentional identical send, or reuse a failed operationId with retryFailed=true for safe inference recovery.',
        inputSchema: jsonSchema<any>({
          type: 'object',
          properties: {
            subagentId: { type: 'string' },
            message: { type: 'string' },
            operationId: { type: 'string', minLength: 1, maxLength: 512 },
            retryFailed: { type: 'boolean' },
          },
          required: ['subagentId', 'message'],
          additionalProperties: false,
        }),
        execute: async (args) => {
          await this.assertScope(scope);
          const child = await this.db.getRepository(ConversationEntity).findOneBy({ id: args.subagentId });
          if (
            !child ||
            child.parentConversationId !== scope.conversationId ||
            child.projectId !== scope.projectId ||
            !child.targetId ||
            !targetIds.includes(child.targetId)
          )
            throw new Error('ACP_SUBAGENT_NOT_AUTHORIZED');
          await this.assertScope(scope, child.targetId);
          return this.messageDispatcher!.dispatch({
            callerConversationId: scope.conversationId as never,
            subagentId: args.subagentId,
            message: args.message,
            operationId:
              args.operationId ??
              (scope.generationRunId
                ? `${scope.generationRunId}:message:${child.id}:${createHash('sha256').update(String(args.message).trim()).digest('hex')}`
                : undefined),
            retryFailed: args.retryFailed,
            abortSignal: scope.abortSignal,
            accountUserId: scope.memoryPrincipal as never,
            executionContext: {
              ...scope.ancestry,
              currentDepth: (scope.ancestry?.currentDepth ?? 0) + 1,
              maxDepth: scope.ancestry?.maxDepth ?? 3,
              parentAgentId: this.caller.id,
              projectId: scope.projectId,
              workspaceRoot: scope.workspaceRoot,
            },
          });
        },
      }) as never;
    if (this.messageDispatcher && scope.conversationId)
      result.inspect_subagent_delivery = tool({
        description: 'Inspect a delivery receipt for an explicitly granted direct child. Received delivery and completed execution are separate states.',
        inputSchema: jsonSchema<any>({
          type: 'object',
          properties: { subagentId: { type: 'string' }, receiptId: { type: 'string' } },
          required: ['subagentId', 'receiptId'],
          additionalProperties: false,
        }),
        execute: async (args) => {
          await this.assertScope(scope);
          const child = await this.db.getRepository(ConversationEntity).findOneBy({ id: args.subagentId });
          if (
            !child ||
            child.parentConversationId !== scope.conversationId ||
            child.projectId !== scope.projectId ||
            !child.targetId ||
            !targetIds.includes(child.targetId)
          )
            throw new Error('ACP_SUBAGENT_NOT_AUTHORIZED');
          await this.assertScope(scope, child.targetId);
          return this.messageDispatcher!.inspectDelivery({
            callerConversationId: scope.conversationId as UUID,
            subagentId: child.id,
            receiptId: args.receiptId,
            accountUserId: scope.memoryPrincipal as UUID | undefined,
          });
        },
      }) as never;
    result.spawn_subagent = tool({
      description:
        'Create a durable child chat for one explicitly granted native agent and run its prompt. Returns subagentId for follow-up message_subagent calls. Requires targetAgentId and stable invocationId; replay returns the existing receipt without rerunning the child.',
      inputSchema: jsonSchema<any>(schemas.spawn),
      execute: async (args) =>
        this.invoke(
          'spawn_subagent',
          args.invocationId,
          [{ targetAgentId: args.targetAgentId, prompt: args.prompt, ...(args.name ? { name: args.name } : {}) }],
          scope,
          undefined,
          args.retryFailed === true,
        ),
    }) as never;
    result.spawn_subagent_team = tool({
      description:
        'Create a durable native team leader who delegates to the declared worker targets and synthesizes their results. leaderTargetAgentId is required; caller grants leader and workers, and the leader grants every worker. The leader is your direct child; workers belong to the leader. Stable invocationId replays the existing receipt.',
      inputSchema: jsonSchema<any>(schemas.team),
      execute: async (args) =>
        this.invoke(
          'spawn_subagent_team',
          args.invocationId,
          args.tasks,
          scope,
          { leaderTargetAgentId: args.leaderTargetAgentId, leaderName: args.leaderName, objective: args.objective },
          args.retryFailed === true,
        ),
    }) as never;
    for (const target of targets) {
      const name = advisorToolNameWithId(target);
      result[name] = tool({
        description: `Consult explicitly granted native agent ${target.name}, using its own configured engine and policy.`,
        inputSchema: jsonSchema<any>(schemas.advisor),
        execute: async (args) => this.invoke(name, args.invocationId, [{ targetAgentId: target.id, prompt: args.question }], scope),
      }) as never;
    }
    return result;
  }

  private key(scope: AcpDelegationScope, invocationId: string): string {
    return createHash('sha256')
      .update(JSON.stringify([scope.projectId, scope.memoryPrincipal, scope.generationRunId, this.caller.id, invocationId]))
      .digest('hex');
  }
  async inspect(invocationId: string, scope: AcpDelegationScope): Promise<unknown> {
    await this.assertScope(scope);
    const [row] = await this.db.query('SELECT id,state,createdAt,targets,resolutionAudit FROM acp_delegation_invocation WHERE id=?', [
      this.key(scope, invocationId),
    ]);
    await this.assertScope(scope);
    if (!row) return { success: false, code: 'ACP_DELEGATION_NOT_FOUND', error: 'No receipt is available in this execution scope' };
    return {
      success: true,
      invocationId,
      state: row.state,
      createdAt: row.createdAt,
      targets: JSON.parse(row.targets),
      active: activeAcpDelegationInvocations.has(row.id),
      resolutionAudit: row.resolutionAudit ? JSON.parse(row.resolutionAudit) : null,
      ...(row.state === 'running' && !activeAcpDelegationInvocations.has(row.id)
        ? { nextStep: 'Inspect evidence and explicitly close the unknown receipt in the human administration UI. Do not retry under a new invocationId.' }
        : {}),
    };
  }

  private async assertScope(scope: AcpDelegationScope, targetAgentId?: string): Promise<void> {
    if (scope.abortSignal?.aborted) throw new Error('ACP_DELEGATION_CANCELLED');
    const settings = await this.settings.getOrCreateDefault();
    const principal = settings.activeAccountId ?? settings.id;
    if (!scope.memoryPrincipal || principal !== scope.memoryPrincipal) throw new Error('ACP_DELEGATION_PRINCIPAL_CHANGED');
    if (!scope.projectId || !scope.generationRunId || this.caller.scopeProjectId !== scope.projectId) throw new Error('ACP_DELEGATION_PROJECT_MISMATCH');
    const project = await this.db.getRepository(ProjectEntity).findOneBy({ id: scope.projectId as never });
    if (!project || project.ownerId !== principal) throw new Error('ACP_DELEGATION_PROJECT_NOT_OWNED');
    const persisted = await this.db.getRepository(AgentEntity).findOneBy({ id: this.caller.id });
    if (!persisted || persisted.scopeProjectId !== scope.projectId) throw new Error('ACP_DELEGATION_CALLER_CHANGED');
    if (targetAgentId && !(await this.resolvePermissions()).some((permission) => permission.kind === 'advisor' && permission.advisorAgentId === targetAgentId))
      throw new Error('ACP_DELEGATION_NOT_GRANTED');
    if ((scope.ancestry?.currentDepth ?? 0) + 1 >= (scope.ancestry?.maxDepth ?? 3)) throw new Error('ACP_DELEGATION_MAX_DEPTH');
  }

  async invoke(name: string, invocationId: string, jobs: Job[], scope: AcpDelegationScope, team?: TeamSelection, retryFailed = false): Promise<unknown> {
    await this.assertScope(scope);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(invocationId ?? '') ||
      !Array.isArray(jobs) ||
      !jobs.length ||
      jobs.length > 3
    )
      throw new Error('ACP_DELEGATION_INPUT_INVALID');
    if (new Set(jobs.map((job) => job.targetAgentId)).size !== jobs.length) throw new Error('ACP_DELEGATION_DUPLICATE_TARGET');
    if (jobs.some((job) => job.name !== undefined && (typeof job.name !== 'string' || !job.name.trim() || job.name.length > 120)))
      throw new Error('ACP_DELEGATION_INPUT_INVALID');
    if (team?.leaderName !== undefined && (typeof team.leaderName !== 'string' || !team.leaderName.trim() || team.leaderName.length > 120))
      throw new Error('ACP_DELEGATION_INPUT_INVALID');
    if (name === 'spawn_subagent_team' && (!team?.leaderTargetAgentId || !this.teamCoordinator)) throw new Error('ACP_TEAM_LEADER_REQUIRED');
    if (team && jobs.some((job) => job.targetAgentId === team.leaderTargetAgentId)) throw new Error('ACP_TEAM_LEADER_CANNOT_BE_WORKER');
    const executionJobs =
      name === 'spawn_subagent_team' && team
        ? [{ targetAgentId: team.leaderTargetAgentId, prompt: team.objective || 'Coordinate the declared workers' }, ...jobs]
        : jobs;
    const permissions = await this.resolvePermissions();
    for (const job of executionJobs) {
      if (typeof job.prompt !== 'string' || !job.prompt.trim() || job.prompt.length > 12000) throw new Error('ACP_DELEGATION_INPUT_INVALID');
      if (!permissions.some((p) => p.kind === 'advisor' && p.advisorAgentId === job.targetAgentId)) throw new Error('ACP_DELEGATION_NOT_GRANTED');
      const target = await readNativeDelegationTarget(this.db, job.targetAgentId);
      if (
        !target ||
        target.id === this.caller.id ||
        target.scopeProjectId !== scope.projectId ||
        !hasPersistedNativeDelegationEngine(target) ||
        scope.ancestry?.agentPath?.includes(target.id)
      )
        throw new Error('ACP_DELEGATION_TARGET_INVALID');
    }
    if ((name === 'spawn_subagent' || name === 'spawn_subagent_team') && (!scope.conversationId || !this.persistedSubagents || !this.messageDispatcher))
      throw new Error('ACP_PERSISTED_SUBAGENT_UNAVAILABLE');
    const hash = createHash('sha256')
      .update(JSON.stringify({ name, jobs, ...(team ? { team } : {}) }))
      .digest('hex');
    const key = this.key(scope, invocationId);
    const teamPlan: AcpTeamPlan | undefined =
      name === 'spawn_subagent_team' && team
        ? {
            version: 1,
            callerAgentId: this.caller.id,
            parentConversationId: scope.conversationId as UUID,
            leaderConversationId: this.childConversationId(scope, invocationId, -1),
            leaderTargetAgentId: team.leaderTargetAgentId as UUID,
            leaderName: team.leaderName,
            objective: team.objective || jobs.map((job) => job.prompt).join('\n'),
            workers: jobs.map((job, index) => ({
              targetAgentId: job.targetAgentId as UUID,
              prompt: job.prompt,
              name: job.name,
              subagentId: this.childConversationId(scope, invocationId, index),
            })),
            projectId: scope.projectId as UUID,
            accountUserId: scope.memoryPrincipal as UUID,
            workspaceRoot: scope.workspaceRoot,
            ancestorDeniedEngines: scope.ancestry?.ancestorDeniedEngines,
            maxDepth: Math.min(3, scope.ancestry?.maxDepth ?? 3),
            leaderDepth: (scope.ancestry?.currentDepth ?? 0) + 1,
            agentPath: scope.ancestry?.agentPath,
          }
        : undefined;
    if (teamPlan) await this.teamCoordinator!.validatePlan(teamPlan, scope.abortSignal);
    // Insert the reservation before invoking a child. A crashed running invocation
    // requires reconciliation; it never automatically repeats possibly completed effects.
    let reserved = false;
    const prior = await runSerializedTransaction(this.db, async (manager) => {
      const [existing] = await manager.query('SELECT * FROM acp_delegation_invocation WHERE id=?', [key]);
      if (existing) {
        if (retryFailed && (name === 'spawn_subagent' || name === 'spawn_subagent_team') && ['failed', 'cancelled'].includes(existing.state)) {
          if (existing.inputHash !== hash) throw new Error('ACP_DELEGATION_INVOCATION_CONFLICT');
          const history = [
            ...JSON.parse(existing.attemptHistory || '[]'),
            { state: existing.state, result: JSON.parse(existing.result), recordedAt: new Date().toISOString() },
          ];
          await manager.query('UPDATE acp_delegation_invocation SET state=?,attemptHistory=? WHERE id=?', ['running', JSON.stringify(history), key]);
          reserved = true;
          activeAcpDelegationInvocations.add(key);
          return { ...existing, retrying: true };
        }
        return existing;
      }
      for (const job of executionJobs) {
        const grant = permissions.find((permission) => permission.kind === 'advisor' && permission.advisorAgentId === job.targetAgentId)!;
        const [usage] = await manager.query(
          'SELECT COUNT(*) AS count FROM acp_delegation_invocation receipt WHERE projectId=? AND principalId=? AND runId=? AND callerId=? AND EXISTS(SELECT 1 FROM json_each(receipt.targets) WHERE value=?)',
          [scope.projectId, scope.memoryPrincipal, scope.generationRunId, this.caller.id, job.targetAgentId],
        );
        if (usage.count >= resolveAdvisorPolicy(grant.advisorPolicy).limits.maxCalls) throw new Error('ACP_DELEGATION_CALL_BUDGET');
      }
      await manager.query('INSERT INTO acp_delegation_invocation(id,projectId,principalId,runId,callerId,inputHash,targets,state) VALUES (?,?,?,?,?,?,?,?)', [
        key,
        scope.projectId,
        scope.memoryPrincipal,
        scope.generationRunId,
        this.caller.id,
        hash,
        JSON.stringify(executionJobs.map((job) => job.targetAgentId)),
        'running',
      ]);
      reserved = true;
      activeAcpDelegationInvocations.add(key);
    }).catch((error) => {
      if (reserved) activeAcpDelegationInvocations.delete(key);
      throw error;
    });
    if (prior && !prior.retrying) {
      if (prior.inputHash !== hash) throw new Error('ACP_DELEGATION_INVOCATION_CONFLICT');
      await this.assertScope(scope);
      if (prior.state === 'running' && this.pending.has(key)) return prior.result ? JSON.parse(prior.result) : this.pending.get(key);
      if (prior.state === 'running')
        return {
          success: false,
          code: 'ACP_DELEGATION_RECONCILIATION_REQUIRED',
          invocationId,
        };
      const result = JSON.parse(prior.result);
      await this.journal(scope, invocationId, prior.state, jobs);
      return result;
    }
    if (!reserved) throw new Error('ACP_DELEGATION_RESERVATION_FAILED');
    let acceptedLeader: SubagentDeliveryReceipt | undefined;
    let notifyAccepted: (() => void) | undefined;
    const accepted = new Promise<void>((resolve) => {
      notifyAccepted = resolve;
    });
    const resumeTeam = async () =>
      this.messageDispatcher!.dispatch({
        callerConversationId: scope.conversationId as UUID,
        subagentId: teamPlan!.leaderConversationId,
        message: teamPlan!.objective,
        operationId: `${teamPlan!.leaderConversationId}:initial`,
        retryFailed: true,
        abortSignal: scope.abortSignal,
        accountUserId: scope.memoryPrincipal as UUID,
        executionContext: { ...scope.ancestry, currentDepth: (scope.ancestry?.currentDepth ?? 0) + 1, maxDepth: scope.ancestry?.maxDepth ?? 3 },
      }) as Promise<AcpTeamResult>;
    const work = this.journal(scope, invocationId, 'started', jobs)
      .then(async () =>
        teamPlan
          ? prior?.retrying
            ? await resumeTeam()
            : await this.teamCoordinator!.start({
                ...teamPlan,
                generationRunId: randomUUID() as UUID,
                abortSignal: scope.abortSignal,
                emit: this.emit,
                onAccepted: async (receipt) => {
                  acceptedLeader = receipt;
                  await runSerializedTransaction(this.db, (manager) =>
                    manager.query('UPDATE acp_delegation_invocation SET result=? WHERE id=? AND state=?', [
                      JSON.stringify({ ...receipt, success: true, invocationId, leaderSubagentId: teamPlan.leaderConversationId, results: [] }),
                      key,
                      'running',
                    ]),
                  );
                  notifyAccepted?.();
                },
              })
          : name === 'spawn_subagent'
            ? await this.runPersistedJobs(jobs, scope, invocationId, retryFailed)
            : await this.runJobs(jobs, scope, invocationId),
      )
      .then(async (result) => {
        // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
        const body = new TraceRedactionService().sanitizeRecord({
          results: result.results,
          ...((result as { conversationMessage?: unknown }).conversationMessage
            ? { conversationMessage: (result as { conversationMessage: unknown }).conversationMessage }
            : {}),
        });
        const safeResult = {
          success: result.success,
          invocationId,
          results: body.results ?? [],
          ...(teamPlan
            ? {
                text: (result as { text?: string }).text || '',
                subagentId: teamPlan.leaderConversationId,
                conversationId: teamPlan.leaderConversationId,
                leaderSubagentId: teamPlan.leaderConversationId,
                conversationMessage: body.conversationMessage,
                receiptId: (result as AcpTeamResult).receiptId,
                messageId: (result as AcpTeamResult).messageId,
                sourceMessageId: (result as AcpTeamResult).sourceMessageId,
                generationRunId: (result as AcpTeamResult).generationRunId,
                deliveryStatus: (result as AcpTeamResult).deliveryStatus,
                executionStatus: (result as AcpTeamResult).executionStatus,
              }
            : {}),
          ...(name === 'spawn_subagent' && result.results.length === 1 && (result.results[0] as { subagentId?: string }).subagentId
            ? {
                subagentId: (result.results[0] as { subagentId: string }).subagentId,
                conversationId: (result.results[0] as { subagentId: string }).subagentId,
              }
            : {}),
          ...(!result.success
            ? {
                code: 'ACP_DELEGATION_FAILED',
                error: 'Delegation did not complete successfully',
              }
            : {}),
          ...(body.truncated ? { truncated: true, details: body } : {}),
        };
        await runSerializedTransaction(this.db, (manager) =>
          manager.query('UPDATE acp_delegation_invocation SET state=?,result=? WHERE id=?', [
            result.success ? 'completed' : scope.abortSignal?.aborted ? 'cancelled' : 'failed',
            JSON.stringify(safeResult),
            key,
          ]),
        );
        await this.journal(scope, invocationId, result.success ? 'completed' : scope.abortSignal?.aborted ? 'cancelled' : 'failed', jobs);
        await this.assertScope(scope);
        return safeResult;
      });
    this.pending.set(key, work);
    void work
      .finally(() => {
        activeAcpDelegationInvocations.delete(key);
        if (this.pending.get(key) === work) this.pending.delete(key);
      })
      .catch(() => undefined);
    if (!teamPlan) return work;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const acknowledgement = (async () => {
      await accepted;
      await new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 35_000);
      });
      return { ...acceptedLeader!, success: true, invocationId, leaderSubagentId: teamPlan.leaderConversationId, results: [] };
    })();
    try {
      return await Promise.race([work, acknowledgement]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async journal(scope: AcpDelegationScope, invocationId: string, status: string, jobs: Job[]): Promise<void> {
    if (!this.traces || !scope.projectId) return;
    const trace = scope.taskId
      ? await this.traces.ensureTaskTrace(scope.taskId)
      : scope.conversationId
        ? await this.traces.ensureConversationTrace({
            projectId: scope.projectId,
            conversationId: scope.conversationId,
            generationRunId: scope.generationRunId,
          })
        : null;
    if (!trace) return;
    if (trace.projectId !== scope.projectId || (scope.conversationId && trace.conversationId && trace.conversationId !== scope.conversationId))
      throw new Error('ACP_DELEGATION_JOURNAL_SCOPE_MISMATCH');
    await this.traces.appendExecutionEvent(trace.id, {
      type: `delegation.invocation.${status}`,
      source: 'acp-native-delegation',
      status,
      toolCallId: invocationId,
      idempotencyKey: `acp-delegation:${this.caller.id}:${scope.generationRunId}:${invocationId}:${status}`,
      payload: {
        invocationId,
        generationRunId: scope.generationRunId,
        taskId: scope.taskId ?? null,
        callerAgentId: this.caller.id,
        targetAgentIds: jobs.map((job) => job.targetAgentId),
      },
    });
  }

  /** Stable UUID per reserved invocation member; replay never creates a replacement child. */
  private childConversationId(scope: AcpDelegationScope, invocationId: string, index: number): UUID {
    const hex = createHash('sha256')
      .update(`persisted-subagent:${this.key(scope, invocationId)}:${index}`)
      .digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}` as UUID;
  }

  private async runPersistedJobs(
    jobs: Job[],
    scope: AcpDelegationScope,
    invocationId: string,
    retryFailed = false,
  ): Promise<{ success: boolean; invocationId: string; results: unknown[] }> {
    if (!scope.conversationId || !this.persistedSubagents || !this.messageDispatcher) throw new Error('ACP_PERSISTED_SUBAGENT_UNAVAILABLE');
    const parentConversationId = scope.conversationId as UUID;
    const controller = new AbortController();
    const signal = scope.abortSignal ? AbortSignal.any([scope.abortSignal, controller.signal]) : controller.signal;
    const depth = (scope.ancestry?.currentDepth ?? 0) + 1;
    const members = jobs.map(async (job, index) => {
      const subagentId = this.childConversationId(scope, invocationId, index);
      let started = false;
      let persisted = false;
      try {
        await this.assertScope(scope, job.targetAgentId);
        if (signal.aborted) throw new Error('ACP_DELEGATION_CANCELLED');
        const target = await readNativeDelegationTarget(this.db, job.targetAgentId);
        if (!target || target.scopeProjectId !== scope.projectId || !hasPersistedNativeDelegationEngine(target))
          throw new Error('ACP_DELEGATION_TARGET_INVALID');
        const child = await this.persistedSubagents!.create({
          parentConversationId,
          targetAgentId: job.targetAgentId as UUID,
          title: job.name,
          subagentId,
          accountUserId: scope.memoryPrincipal as UUID | undefined,
        });
        if (
          child.id !== subagentId ||
          child.parentConversationId !== parentConversationId ||
          child.projectId !== scope.projectId ||
          child.targetId !== job.targetAgentId
        )
          throw new Error('ACP_SUBAGENT_NOT_AUTHORIZED');
        persisted = true;
        await this.assertScope(scope, job.targetAgentId);
        if (signal.aborted) throw new Error('ACP_DELEGATION_CANCELLED');
        this.emit?.({ type: 'subagent-start', subagentId, depth, role: target.name });
        started = true;
        const result = await this.messageDispatcher!.dispatch({
          callerConversationId: parentConversationId,
          subagentId,
          message: job.prompt,
          operationId: `${subagentId}:initial`,
          retryFailed,
          abortSignal: signal,
          accountUserId: scope.memoryPrincipal as UUID | undefined,
          executionContext: {
            ...scope.ancestry,
            currentDepth: depth,
            maxDepth: scope.ancestry?.maxDepth ?? 3,
            parentAgentId: this.caller.id,
            projectId: scope.projectId,
            workspaceRoot: scope.workspaceRoot,
          },
        });
        await this.assertScope(scope, job.targetAgentId);
        if (signal.aborted) throw new Error('ACP_DELEGATION_CANCELLED');
        const terminalFailure = result.executionStatus === 'failed' || result.executionStatus === 'cancelled';
        if (!result.executionStatus || result.executionStatus === 'completed') this.emit?.({ type: 'subagent-done', subagentId, depth, result: result.text });
        else if (terminalFailure) this.emit?.({ type: 'subagent-error', subagentId, depth, error: result.error || 'Child execution failed or was cancelled' });
        return { success: !terminalFailure, targetAgentId: job.targetAgentId, subagentId, conversationId: subagentId, ...result };
      } catch (error) {
        const cancelled = signal.aborted;
        controller.abort();
        if (started) this.emit?.({ type: 'subagent-error', subagentId, depth, error: cancelled ? 'Child execution was cancelled' : 'Child execution failed' });
        return {
          success: false,
          targetAgentId: job.targetAgentId,
          ...(persisted ? { subagentId, conversationId: subagentId } : {}),
          error: 'Child execution failed or was cancelled',
          code: cancelled ? 'ACP_DELEGATION_CANCELLED' : 'ACP_DELEGATION_CHILD_FAILED',
        };
      }
    });
    const results = await Promise.all(members);
    return { success: results.every((result) => result.success) && !scope.abortSignal?.aborted, invocationId, results };
  }

  private async runJobs(jobs: Job[], scope: AcpDelegationScope, invocationId: string): Promise<{ success: boolean; invocationId: string; results: unknown[] }> {
    const controller = new AbortController();
    const signal = scope.abortSignal ? AbortSignal.any([scope.abortSignal, controller.signal]) : controller.signal;
    const settings = await this.settings.getOrCreateDefault();
    // Preserve one caller object per connection so the advisor's call-budget ledger
    // cannot be reset by rebuilding discovery between calls.
    this.caller.toolCallPermissions = await this.resolvePermissions();
    const members = jobs.map(async (job, index) => {
      let stream: ReturnType<AdvisorExecutorContract['consultAdvisorStream']> | undefined;
      try {
        await this.assertScope(scope, job.targetAgentId);
        if (signal.aborted) throw new Error('ACP_DELEGATION_CANCELLED');
        stream = this.advisor.consultAdvisorStream({
          callerAgent: this.caller,
          advisorRef: { id: job.targetAgentId },
          question: job.prompt,
          depth: (scope.ancestry?.currentDepth ?? 0) + 1,
          userSettings: settings,
          abortSignal: signal,
          executionContext: {
            ...scope.ancestry,
            projectId: scope.projectId,
            workspaceRoot: scope.workspaceRoot,
            conversationId: scope.conversationId,
            generationRunId: scope.generationRunId,
            userProfileId: scope.memoryPrincipal,
            parentAgentId: this.caller.id,
            agentPath: [...(scope.ancestry?.agentPath ?? []), this.caller.id],
            currentDepth: scope.ancestry?.currentDepth ?? 0,
            childId: `${invocationId}:${index}`,
          },
        });
        let next = await stream.next();
        while (!next.done) {
          await this.assertScope(scope, job.targetAgentId);
          this.emit?.(next.value as MessageStreamChunk);
          next = await stream.next();
        }
        await this.assertScope(scope, job.targetAgentId);
        if (next.value.error) throw new Error(next.value.errorCode ?? 'ACP_DELEGATION_CHILD_FAILED');
        return { targetAgentId: job.targetAgentId, ...next.value };
      } catch (error) {
        controller.abort();
        throw error;
      } finally {
        await stream?.return({ text: '', error: 'cancelled' });
      }
    });
    const results = await Promise.allSettled(members);
    return {
      success: results.every((result) => result.status === 'fulfilled') && !signal.aborted,
      invocationId,
      results: results.map((result, index) =>
        result.status === 'fulfilled'
          ? result.value
          : {
              targetAgentId: jobs[index].targetAgentId,
              error: 'Child execution failed or was cancelled',
              code: signal.aborted ? 'ACP_DELEGATION_CANCELLED' : 'ACP_DELEGATION_CHILD_FAILED',
            },
      ),
    };
  }
}
