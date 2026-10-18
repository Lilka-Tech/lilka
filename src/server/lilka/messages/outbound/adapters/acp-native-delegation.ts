import type { ExecutionTraceService } from "@/server/lilka/execution-traces/application/services/execution-trace.service";
import { TraceRedactionService } from "@/server/lilka/execution-traces/domain/services/trace-redaction.service";
import { AcpDelegationSchemaMigrationSeed } from "@/server/lilka/acps/outbound/seed/acp-delegation-schema-migration.seed";
import {
	acpNativeDelegationSchemas,
	hasPersistedNativeDelegationEngine,
} from "@/server/shared/types/acp-native-delegation";
import { readNativeDelegationTarget } from "@/server/lilka/agents/domain/services/native-delegation-target";
import { resolveAdvisorPolicy } from "@/server/shared/types/advisor-policy";
import { activeAcpDelegationInvocations } from '@/server/lilka/acps/domain/services/acp-delegation-active';
import { createHash } from "node:crypto";
import type { DataSource } from "typeorm";
import { ProjectEntity } from "@/server/lilka/projects/domain/entities/project.entity";
import { AgentEntity } from "@/server/lilka/agents/domain/entities/agent.entity";
import type { ToolCallPermissionEntity } from "@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity";
import { advisorToolNameWithId } from "@/server/lilka/tools/domain/services/advisor-tool-name";
import { runSerializedTransaction } from "@/server/shared/helpers/sqlite-write-coordinator.helper";
import { loadAiRuntime } from "@/server/shared/modules/ai/ai-runtime";
import type {
	DomainToolSet,
	MessageStreamChunk,
} from "@/server/shared/types/message-generation.type";
import type { AdvisorExecutorContract } from "../../domain/contracts/advisor-executor.contract";
import type { UserSettingsContract } from "../../domain/contracts/user-settings.contract";
import type { SubagentExecutionContext } from "../../domain/contracts/subagent-executor.contract";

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
type Job = { targetAgentId: string; prompt: string };

/** ACP delegates to persisted, explicitly granted agents, never an invented parent ModelEntity. */
export class AcpNativeDelegation {
	private readonly pending = new Map<string, Promise<unknown>>();
	private prepared?: Promise<void>;
	constructor(
		private readonly db: DataSource,
		private readonly advisor: AdvisorExecutorContract,
		private readonly settings: UserSettingsContract,
		private readonly caller: AgentEntity,
		private readonly resolvePermissions: () => Promise<
			ToolCallPermissionEntity[]
		>,
		private readonly emit?: (event: MessageStreamChunk) => void,
		private readonly traces?: ExecutionTraceService,
	) {}

	private prepare(): Promise<void> {
		this.prepared ??= new AcpDelegationSchemaMigrationSeed(this.db)
			.run()
			.catch((error) => {
				this.prepared = undefined;
				throw error;
			});
		return this.prepared;
	}

	async tools(scope: AcpDelegationScope): Promise<DomainToolSet> {
		if (!scope.projectId || !scope.generationRunId) return {};
		const project = await this.db
			.getRepository(ProjectEntity)
			.findOneBy({ id: scope.projectId as never });
		if (
			!project?.ownerId ||
			(scope.memoryPrincipal && project.ownerId !== scope.memoryPrincipal)
		)
			return {};
		const permissions = await this.resolvePermissions();
		const targets = [] as AgentEntity[];
		for (const permission of permissions.filter(
			(p) => p.kind === "advisor" && p.advisorAgentId,
		)) {
			const target = await readNativeDelegationTarget(
				this.db,
				permission.advisorAgentId!,
			);
			if (
				target &&
				target.id !== this.caller.id &&
				target.scopeProjectId === scope.projectId &&
				hasPersistedNativeDelegationEngine(target)
			)
				targets.push(target);
		}
		const { tool, jsonSchema } = await loadAiRuntime();
		const targetIds = targets.map((target) => target.id);
		const schemas = acpNativeDelegationSchemas(targetIds);
		const result: DomainToolSet = {};
    result.inspect_delegation = tool({ description: 'Inspect only this caller/run receipt metadata. Never executes, closes, retries or changes a delegation. Unknown outcomes can only be closed explicitly in the human administration UI.', inputSchema: jsonSchema<any>({ type: 'object', properties: { invocationId: { type: 'string', format: 'uuid' } }, required: ['invocationId'], additionalProperties: false }), execute: args => this.inspect(args.invocationId, scope) }) as never;
    if (!targets.length) return result;
		result.spawn_subagent = tool({
			description:
				"Run one explicitly granted persisted native agent with its own configured engine and permissions. This ACP variant requires targetAgentId; it does not inherit an ACP model or accept a replacement system prompt.",
			inputSchema: jsonSchema<any>(schemas.spawn),
			execute: async (args) =>
				this.invoke(
					"spawn_subagent",
					args.invocationId,
					[{ targetAgentId: args.targetAgentId, prompt: args.prompt }],
					scope,
				),
		}) as never;
		result.spawn_subagent_team = tool({
			description:
				"Run up to three explicitly granted native agents in parallel and return their individual results. Each member uses its own configured engine. All targets are authorized before any member starts; cancellation joins every member.",
			inputSchema: jsonSchema<any>(schemas.team),
			execute: async (args) =>
				this.invoke(
					"spawn_subagent_team",
					args.invocationId,
					args.tasks,
					scope,
				),
		}) as never;
		for (const target of targets) {
			const name = advisorToolNameWithId(target);
			result[name] = tool({
				description: `Consult explicitly granted native agent ${target.name}, using its own configured engine and policy.`,
				inputSchema: jsonSchema<any>(schemas.advisor),
				execute: async (args) =>
					this.invoke(
						name,
						args.invocationId,
						[{ targetAgentId: target.id, prompt: args.question }],
						scope,
					),
			}) as never;
		}
		return result;
	}

  private key(scope: AcpDelegationScope, invocationId: string): string {
    return createHash('sha256').update(JSON.stringify([scope.projectId, scope.memoryPrincipal, scope.generationRunId, this.caller.id, invocationId])).digest('hex');
  }
  async inspect(invocationId: string, scope: AcpDelegationScope): Promise<unknown> {
    await this.assertScope(scope);
    await this.prepare();
    const [row] = await this.db.query('SELECT id,state,createdAt,targets,resolutionAudit FROM acp_delegation_invocation WHERE id=?', [this.key(scope, invocationId)]);
    await this.assertScope(scope);
    if (!row) return { success: false, code: 'ACP_DELEGATION_NOT_FOUND', error: 'No receipt is available in this execution scope' };
    return { success: true, invocationId, state: row.state, createdAt: row.createdAt, targets: JSON.parse(row.targets), active: activeAcpDelegationInvocations.has(row.id), resolutionAudit: row.resolutionAudit ? JSON.parse(row.resolutionAudit) : null, ...(row.state === 'running' && !activeAcpDelegationInvocations.has(row.id) ? { nextStep: 'Inspect evidence and explicitly close the unknown receipt in the human administration UI. Do not retry under a new invocationId.' } : {}) };
  }

	private async assertScope(
		scope: AcpDelegationScope,
		targetAgentId?: string,
	): Promise<void> {
		if (scope.abortSignal?.aborted) throw new Error("ACP_DELEGATION_CANCELLED");
		const settings = await this.settings.getOrCreateDefault();
		const principal = settings.activeAccountId ?? settings.id;
		if (!scope.memoryPrincipal || principal !== scope.memoryPrincipal)
			throw new Error("ACP_DELEGATION_PRINCIPAL_CHANGED");
		if (
			!scope.projectId ||
			!scope.generationRunId ||
			this.caller.scopeProjectId !== scope.projectId
		)
			throw new Error("ACP_DELEGATION_PROJECT_MISMATCH");
		const project = await this.db
			.getRepository(ProjectEntity)
			.findOneBy({ id: scope.projectId as never });
		if (!project || project.ownerId !== principal)
			throw new Error("ACP_DELEGATION_PROJECT_NOT_OWNED");
		const persisted = await this.db
			.getRepository(AgentEntity)
			.findOneBy({ id: this.caller.id });
		if (!persisted || persisted.scopeProjectId !== scope.projectId)
			throw new Error("ACP_DELEGATION_CALLER_CHANGED");
		if (
			targetAgentId &&
			!(await this.resolvePermissions()).some(
				(permission) =>
					permission.kind === "advisor" &&
					permission.advisorAgentId === targetAgentId,
			)
		)
			throw new Error("ACP_DELEGATION_NOT_GRANTED");
		if (
			(scope.ancestry?.currentDepth ?? 0) + 1 >=
			(scope.ancestry?.maxDepth ?? 3)
		)
			throw new Error("ACP_DELEGATION_MAX_DEPTH");
	}

	async invoke(
		name: string,
		invocationId: string,
		jobs: Job[],
		scope: AcpDelegationScope,
	): Promise<unknown> {
		await this.assertScope(scope);
		if (
			!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
				invocationId ?? "",
			) ||
			!Array.isArray(jobs) ||
			!jobs.length ||
			jobs.length > 3
		)
			throw new Error("ACP_DELEGATION_INPUT_INVALID");
		if (new Set(jobs.map((job) => job.targetAgentId)).size !== jobs.length)
			throw new Error("ACP_DELEGATION_DUPLICATE_TARGET");
		const permissions = await this.resolvePermissions();
		for (const job of jobs) {
			if (
				typeof job.prompt !== "string" ||
				!job.prompt.trim() ||
				job.prompt.length > 12000
			)
				throw new Error("ACP_DELEGATION_INPUT_INVALID");
			if (
				!permissions.some(
					(p) => p.kind === "advisor" && p.advisorAgentId === job.targetAgentId,
				)
			)
				throw new Error("ACP_DELEGATION_NOT_GRANTED");
			const target = await readNativeDelegationTarget(
				this.db,
				job.targetAgentId,
			);
			if (
				!target ||
				target.id === this.caller.id ||
				target.scopeProjectId !== scope.projectId ||
				!hasPersistedNativeDelegationEngine(target) ||
				scope.ancestry?.agentPath?.includes(target.id)
			)
				throw new Error("ACP_DELEGATION_TARGET_INVALID");
		}
		await this.prepare();
		const hash = createHash("sha256")
			.update(JSON.stringify({ name, jobs }))
			.digest("hex");
		const key = this.key(scope, invocationId);
		// Insert the reservation before invoking a child. A crashed running invocation
		// requires reconciliation; it never automatically repeats possibly completed effects.
		let reserved = false;
		const prior = await runSerializedTransaction(this.db, async (manager) => {
			const [existing] = await manager.query(
				"SELECT * FROM acp_delegation_invocation WHERE id=?",
				[key],
			);
			if (existing) return existing;
			for (const job of jobs) {
				const grant = permissions.find(
					(permission) =>
						permission.kind === "advisor" &&
						permission.advisorAgentId === job.targetAgentId,
				)!;
				const [usage] = await manager.query(
					"SELECT COUNT(*) AS count FROM acp_delegation_invocation receipt WHERE projectId=? AND principalId=? AND runId=? AND callerId=? AND EXISTS(SELECT 1 FROM json_each(receipt.targets) WHERE value=?)",
					[
						scope.projectId,
						scope.memoryPrincipal,
						scope.generationRunId,
						this.caller.id,
						job.targetAgentId,
					],
				);
				if (
					usage.count >=
					resolveAdvisorPolicy(grant.advisorPolicy).limits.maxCalls
				)
					throw new Error("ACP_DELEGATION_CALL_BUDGET");
			}
			await manager.query(
				"INSERT INTO acp_delegation_invocation(id,projectId,principalId,runId,callerId,inputHash,targets,state) VALUES (?,?,?,?,?,?,?,?)",
				[
					key,
					scope.projectId,
					scope.memoryPrincipal,
					scope.generationRunId,
					this.caller.id,
					hash,
					JSON.stringify(jobs.map((job) => job.targetAgentId)),
					"running",
				],
			);
			reserved = true;
      activeAcpDelegationInvocations.add(key);
		}).catch(error => { if (reserved) activeAcpDelegationInvocations.delete(key); throw error; });
		if (prior) {
			if (prior.inputHash !== hash)
				throw new Error("ACP_DELEGATION_INVOCATION_CONFLICT");
			await this.assertScope(scope);
			if (prior.state === "running" && this.pending.has(key))
				return this.pending.get(key);
			if (prior.state === "running")
				return {
					success: false,
					code: "ACP_DELEGATION_RECONCILIATION_REQUIRED",
					invocationId,
				};
			const result = JSON.parse(prior.result);
			await this.journal(scope, invocationId, prior.state, jobs);
			return result;
		}
		if (!reserved) throw new Error("ACP_DELEGATION_RESERVATION_FAILED");
		const work = this.journal(scope, invocationId, "started", jobs)
			.then(() => this.runJobs(jobs, scope, invocationId))
			.then(async (result) => {
				const body = new TraceRedactionService().sanitizeRecord({
					results: result.results,
				});
				const safeResult = {
					success: result.success,
					invocationId,
					results: body.results ?? [],
					...(!result.success
						? {
								code: "ACP_DELEGATION_FAILED",
								error: "Delegation did not complete successfully",
							}
						: {}),
					...(body.truncated ? { truncated: true, details: body } : {}),
				};
				await runSerializedTransaction(this.db, (manager) =>
					manager.query(
						"UPDATE acp_delegation_invocation SET state=?,result=? WHERE id=?",
						[
							result.success
								? "completed"
								: scope.abortSignal?.aborted
									? "cancelled"
									: "failed",
							JSON.stringify(safeResult),
							key,
						],
					),
				);
				await this.journal(
					scope,
					invocationId,
					result.success
						? "completed"
						: scope.abortSignal?.aborted
							? "cancelled"
							: "failed",
					jobs,
				);
				await this.assertScope(scope);
				return safeResult;
			});
		this.pending.set(key, work);
		try {
			return await work;
		} finally {
      activeAcpDelegationInvocations.delete(key);
			if (this.pending.get(key) === work) this.pending.delete(key);
		}
	}

	private async journal(
		scope: AcpDelegationScope,
		invocationId: string,
		status: string,
		jobs: Job[],
	): Promise<void> {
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
		if (
			trace.projectId !== scope.projectId ||
			(scope.conversationId &&
				trace.conversationId &&
				trace.conversationId !== scope.conversationId)
		)
			throw new Error("ACP_DELEGATION_JOURNAL_SCOPE_MISMATCH");
		await this.traces.appendExecutionEvent(trace.id, {
			type: `delegation.invocation.${status}`,
			source: "acp-native-delegation",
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

	private async runJobs(
		jobs: Job[],
		scope: AcpDelegationScope,
		invocationId: string,
	): Promise<{ success: boolean; invocationId: string; results: unknown[] }> {
		const controller = new AbortController();
		const signal = scope.abortSignal
			? AbortSignal.any([scope.abortSignal, controller.signal])
			: controller.signal;
		const settings = await this.settings.getOrCreateDefault();
		// Preserve one caller object per connection so the advisor's call-budget ledger
		// cannot be reset by rebuilding discovery between calls.
		this.caller.toolCallPermissions = await this.resolvePermissions();
		const members = jobs.map(async (job, index) => {
			let stream:
				| ReturnType<AdvisorExecutorContract["consultAdvisorStream"]>
				| undefined;
			try {
				await this.assertScope(scope, job.targetAgentId);
				if (signal.aborted) throw new Error("ACP_DELEGATION_CANCELLED");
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
				if (next.value.error)
					throw new Error(
						next.value.errorCode ?? "ACP_DELEGATION_CHILD_FAILED",
					);
				return { targetAgentId: job.targetAgentId, ...next.value };
			} catch (error) {
				controller.abort();
				throw error;
			} finally {
				await stream?.return({ text: "", error: "cancelled" });
			}
		});
		const results = await Promise.allSettled(members);
		return {
			success:
				results.every((result) => result.status === "fulfilled") &&
				!signal.aborted,
			invocationId,
			results: results.map((result, index) =>
				result.status === "fulfilled"
					? result.value
					: {
							targetAgentId: jobs[index].targetAgentId,
							error: "Child execution failed or was cancelled",
							code: signal.aborted
								? "ACP_DELEGATION_CANCELLED"
								: "ACP_DELEGATION_CHILD_FAILED",
						},
			),
		};
	}
}
