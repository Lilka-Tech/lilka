import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable, NotFoundException, type OnModuleDestroy, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationTargetScopeService } from '@/server/lilka/conversations/domain/services/conversation-target-scope.service';
import { EMPTY_TOOL_AFTER_PLAN } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { ResolvedToolAfterPlan } from '@/server/shared/hooks/tool-after-plan';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProcessManagerContract } from '../contracts/acp-process-manager.contract';
import { type AcpDiscoveryResult, type AcpLiveConnectionHandle, type AcpPermittedMcp, AcpStreamPort } from '../contracts/acp-stream.port';
import { AgentContract } from '../contracts/agent.contract';
import { AgentCapabilityResolverService } from './agent-capability-resolver.service';
import { FreeResourceReadinessService, type ResourceReadiness } from './free-resource-readiness.service';

export type AcpWarmSessionStatus = 'warming' | 'ready' | 'busy' | 'error';

export type EnsureAcpWarmSessionInput = {
  projectId?: UUID | null;
  conversationId: UUID;
  agentId: UUID;
  workspaceCwd?: string;
};

export type AcpWarmSessionSnapshot = {
  providerId?: string;
  providerName?: string;
  warmSessionId: UUID;
  status: AcpWarmSessionStatus;
  ok: boolean;
  error?: string | null;
  configOptions: AcpDiscoveryResult['configOptions'];
  modes: AcpDiscoveryResult['modes'];
  availableCommands: AcpDiscoveryResult['availableCommands'];
  readiness?: ResourceReadiness[];
};

type WarmSessionEntry = {
  warmSessionId: UUID;
  providerId?: string;
  providerName?: string;
  conversationId: UUID;
  key: string;
  status: AcpWarmSessionStatus;
  fingerprint: string;
  connection: AcpLiveConnectionHandle | null;
  discovery: AcpDiscoveryResult;
  lastHeartbeatAt: number;
  warmPromise: Promise<AcpWarmSessionSnapshot> | null;
  releaseRequested: boolean;
  workspaceCwd?: string;
  error?: string;
  siblings?: UUID[];
  standbyPromise?: Promise<void>;
  closePromise?: Promise<void>;
  automatic?: boolean;
};

@Injectable()
export class AcpWarmSessionService implements OnModuleDestroy {
  private static readonly MAX_SESSIONS = 4;
  private static readonly IDLE_TTL_MS = 90_000;
  private readonly sessions = new Map<UUID, WarmSessionEntry>();
  private readonly keyIndex = new Map<string, UUID>();
  private shuttingDown = false;
  private readonly cleanupTimer: ReturnType<typeof setInterval>;

  constructor(
    private readonly acpStream: AcpStreamPort,
    private readonly agentService: AgentContract,
    private readonly capabilityResolver: AgentCapabilityResolverService,
    private readonly worktrees: WorktreeService,
    @InjectPinoLogger(AcpWarmSessionService.name)
    private readonly logger: PinoLogger,
    private readonly targetScope: ConversationTargetScopeService,
    @Optional() @Inject(ModuleRef) private readonly moduleRef?: ModuleRef,
    @Optional() private readonly hookConfigurations?: HookConfigurationRepository,
    @Optional() private readonly readiness?: FreeResourceReadinessService,
    @Optional() private readonly processManager?: AcpProcessManagerContract,
  ) {
    this.cleanupTimer = setInterval(
      () => void this.pruneIdleSessions().catch((error) => this.logger.warn({ error: this.errorMessage(error) }, 'ACP idle cleanup failed')),
      30_000,
    );
    this.cleanupTimer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    clearInterval(this.cleanupTimer);
    const results = await Promise.allSettled([...this.sessions.keys()].map((sessionId) => this.release(sessionId, { force: true })));
    for (const result of results)
      if (result.status === 'rejected') {
        this.logger.warn({ error: this.errorMessage(result.reason) }, 'ACP shutdown cleanup failed');
        // Do not reject this early Nest hook: the manager must still terminate all owned processes.
        this.processManager?.recordShutdownCleanupFailure(result.reason);
      }
  }

  private maybeAuditFreeModels(agent: AgentEntity): void {
    if (!agent.lilkaFreeRouting || !this.readiness) return;
    const models = (agent.resolvedExecutionSequence ?? []).flatMap((entry) => (entry.type === 'model' ? [entry.entity] : []));
    void this.readiness.auditModels(models).catch(() => {});
  }

  private async maybeProbeFreeReadiness(
    agent: AgentEntity,
    provider: { id?: string; command: string; args?: string[]; envData?: Record<string, string> },
  ): Promise<void> {
    if (!agent.lilkaFreeRouting || !this.readiness) return;
    await this.readiness.checkAcp(agent, provider);
  }

  async ensure(input: EnsureAcpWarmSessionInput): Promise<AcpWarmSessionSnapshot> {
    if (this.shuttingDown) throw new ConflictException('ACP_WARM_SHUTTING_DOWN');
    await this.targetScope.assertAgentPrewarm(input);
    const agent = await this.agentService.queryAgentById(input.agentId);
    this.maybeAuditFreeModels(agent);
    const providers = agent.resolvedExecutionSequence?.filter((entry) => entry.type === 'acp') ?? [];
    if (!providers.length) return this.ensureOne(input, agent);
    let lastError: string | null = null;
    for (const provider of providers) {
      const result = await this.ensureOne(input, this.forProvider(agent, provider.id));
      if (!result.ok) {
        lastError = result.error ?? lastError;
        continue;
      }
      this.warmStandby(
        agent,
        input,
        result.warmSessionId,
        providers.filter((candidate) => candidate.id !== provider.id),
      );
      return result;
    }
    throw new Error(
      providers.length === 1 && lastError ? lastError : 'Nenhum ACP disponível para aquecimento. Confira autenticação, cota e modelos disponíveis.',
    );
  }

  /** Warms the next ACP provider speculatively so failover borrows a live session. */
  private warmStandby(agent: AgentEntity, input: EnsureAcpWarmSessionInput, primaryId: UUID, standbyProviders: Array<{ id: string }>): void {
    const root = this.sessions.get(primaryId);
    const standbyId = standbyProviders[0]?.id;
    if (!root || !standbyId) return;
    root.standbyPromise = (async () => {
      const result = await this.ensureOne(input, this.forProvider(agent, standbyId), standbyId);
      if (!result.ok || this.sessions.get(primaryId) !== root) return;
      const sibling = this.sessions.get(result.warmSessionId);
      if (!sibling) return;
      sibling.providerId = standbyId;
      root.siblings = [...(root.siblings ?? []).filter((id) => id !== result.warmSessionId), result.warmSessionId];
    })()
      .catch((error) => {
        this.logger.warn(`ACP standby warm failed: ${this.errorMessage(error)}`);
      })
      .finally(() => {
        root.standbyPromise = undefined;
      });
  }

  private forProvider(agent: AgentEntity, providerId?: string): AgentEntity {
    const entries = agent.resolvedExecutionSequence ?? [];
    const selected = entries.find((entry) => entry.type === 'acp' && entry.id === providerId);
    return selected ? { ...agent, resolvedExecutionSequence: [selected, ...entries.filter((entry) => entry !== selected)] } : agent;
  }

  private async ensureOne(input: EnsureAcpWarmSessionInput, agent: AgentEntity, siblingId?: string): Promise<AcpWarmSessionSnapshot> {
    const key = this.buildKey(input) + (siblingId ? `:${siblingId}` : '');
    const toolAfterPlan = EMPTY_TOOL_AFTER_PLAN;
    const conversationAcpOptions = agent.lilkaFreeRouting ? null : await this.resolveConversationAcpOptions(input.conversationId);
    const fingerprint = await this.buildFingerprint(agent, toolAfterPlan, input.projectId ?? undefined, conversationAcpOptions);

    if (this.shuttingDown) throw new ConflictException('ACP_WARM_SHUTTING_DOWN');
    const existingId = this.keyIndex.get(key);
    if (existingId) {
      const existing = this.sessions.get(existingId);
      if (existing?.releaseRequested) throw new ConflictException('ACP_WARM_SESSION_RELEASING');
      if (existing && existing.fingerprint === fingerprint) {
        existing.lastHeartbeatAt = Date.now();
        if (existing.status === 'warming' && existing.warmPromise) {
          return existing.warmPromise;
        }
        if (existing.status === 'busy') return this.toSnapshot(existing);
        if (existing.status === 'ready' && existing.connection) {
          existing.discovery = this.acpStream.toDiscoveryResult(existing.connection);
          if (existing.discovery.ok) return this.toSnapshot(existing);
        }
      }
      if (existing?.status === 'busy') throw new ConflictException('ACP_WARM_CONFIGURATION_BUSY');
      await this.release(existingId);
    }

    if (this.sessions.size >= AcpWarmSessionService.MAX_SESSIONS) {
      const idle = [...this.sessions.values()]
        .filter((item) => item.status === 'ready' || item.status === 'error')
        .sort((a, b) => a.lastHeartbeatAt - b.lastHeartbeatAt)[0];
      if (idle) await this.release(idle.warmSessionId);
      // Recheck after async termination: concurrent initializers also reserve capacity.
      if (this.sessions.size >= AcpWarmSessionService.MAX_SESSIONS) throw new ConflictException('ACP_WARM_POOL_CAPACITY');
    }
    if (this.shuttingDown) throw new ConflictException('ACP_WARM_SHUTTING_DOWN');
    const warmSessionId = randomUUID() as UUID;
    const entry: WarmSessionEntry = {
      warmSessionId,
      providerId: this.resolvePrimaryProvider(agent)?.id,
      providerName: this.resolvePrimaryProvider(agent)?.name,
      conversationId: input.conversationId,
      key,
      status: 'warming',
      automatic: agent.lilkaFreeRouting,
      fingerprint,
      connection: null,
      discovery: {
        ok: false,
        configOptions: [],
        modes: null,
        availableCommands: [],
      },
      lastHeartbeatAt: Date.now(),
      warmPromise: null,
      releaseRequested: false,
    };
    this.sessions.set(warmSessionId, entry);
    this.keyIndex.set(key, warmSessionId);

    entry.warmPromise = this.warmSession(entry, agent, input, toolAfterPlan, conversationAcpOptions).finally(() => {
      entry.warmPromise = null;
    });

    return entry.warmPromise;
  }

  assertProviderAvailableForDeletion(providerId: string): void {
    if ([...this.sessions.values()].some((entry) => entry.providerId === providerId)) {
      throw new ConflictException(
        'ACP possui uma sessão ativa. Encerre a execução e feche a conversa que utiliza esse backend antes de excluir. Nenhum recurso foi alterado.',
      );
    }
  }

  async releaseForConversation(conversationId: UUID): Promise<void> {
    for (const entry of [...this.sessions.values()].filter((session) => session.conversationId === conversationId)) {
      if (entry.warmPromise) await entry.warmPromise;
      if (this.sessions.get(entry.warmSessionId) !== entry) continue;
      if (entry.status === 'busy') throw new ConflictException('A conversa ainda possui uma execução ACP ativa. Encerre a execução antes de excluir.');
      // Unlike idle cleanup, deletion must preserve the record if process
      // termination fails, so callers can retry without orphaning the runtime.
      if (entry.connection)
        await this.acpStream.closeConnection(entry.connection, {
          closeSession: true,
          killProcess: true,
        });
      this.sessions.delete(entry.warmSessionId);
      if (this.keyIndex.get(entry.key) === entry.warmSessionId) this.keyIndex.delete(entry.key);
    }
  }

  async acquire(warmSessionId: UUID, scope: EnsureAcpWarmSessionInput): Promise<AcpLiveConnectionHandle> {
    await this.targetScope.assertAgentExecution(scope);
    const entry = this.requireEntry(warmSessionId);
    if (entry.key !== this.buildKey(scope) && entry.key !== `${this.buildKey(scope)}:${entry.providerId}`)
      throw new Error('ACP warm session does not belong to this execution scope');
    if (entry.releaseRequested || entry.status !== 'ready' || !entry.connection) {
      throw new Error(`ACP warm session ${warmSessionId} is not ready (status=${entry.status})`);
    }
    const agent = this.forProvider(await this.agentService.queryAgentById(scope.agentId), entry.providerId);
    const toolAfterPlan = EMPTY_TOOL_AFTER_PLAN;
    const conversationAcpOptions = agent.lilkaFreeRouting ? null : await this.resolveConversationAcpOptions(scope.conversationId);
    if (
      entry.fingerprint !== (await this.buildFingerprint(agent, toolAfterPlan, scope.projectId ?? undefined, conversationAcpOptions)) ||
      (scope.workspaceCwd && entry.workspaceCwd !== scope.workspaceCwd)
    ) {
      await this.release(warmSessionId);
      throw new Error('ACP warm session configuration changed; create a fresh execution session');
    }
    // Metadata reads above are asynchronous. Another request may have acquired
    // or released this entry while they were pending.
    if (this.sessions.get(warmSessionId) !== entry || entry.releaseRequested || entry.status !== 'ready' || !entry.connection)
      throw new Error('ACP warm session is no longer available');
    entry.discovery = this.acpStream.toDiscoveryResult(entry.connection);
    if (!entry.discovery.ok) {
      this.invalidate(warmSessionId, entry.discovery.error ?? 'ACP connection closed');
      throw new Error(entry.discovery.error ?? 'ACP connection closed; create a fresh execution session');
    }
    entry.status = 'busy';
    entry.lastHeartbeatAt = Date.now();
    return entry.connection;
  }

  async acquireProvider(
    warmSessionId: UUID,
    providerId: string,
    scope: EnsureAcpWarmSessionInput,
  ): Promise<{ warmSessionId: UUID; connection: AcpLiveConnectionHandle } | undefined> {
    const root = this.requireEntry(warmSessionId);
    if (root.providerId !== providerId) await root.standbyPromise;
    for (const id of [warmSessionId, ...(root.siblings ?? [])]) {
      const entry = this.sessions.get(id);
      if (entry?.providerId === providerId) return { warmSessionId: id, connection: await this.acquire(id, scope) };
    }
    return undefined;
  }

  releaseAcquire(warmSessionId: UUID): void {
    const entry = this.sessions.get(warmSessionId);
    if (!entry) return;
    if (entry.status === 'busy' && entry.connection) {
      if (entry.releaseRequested) {
        entry.status = 'ready';
        void this.release(warmSessionId).catch((error) => this.logger.warn({ error: this.errorMessage(error) }, 'ACP cleanup failed'));
        return;
      }
      entry.discovery = this.acpStream.toDiscoveryResult(entry.connection);
      if (!entry.discovery.ok) {
        this.invalidate(warmSessionId, entry.discovery.error ?? 'ACP connection closed');
        return;
      }
      entry.status = 'ready';
      entry.lastHeartbeatAt = Date.now();
    }
  }

  invalidate(warmSessionId: UUID, error?: string): void {
    const entry = this.sessions.get(warmSessionId);
    if (!entry) return;
    entry.status = 'error';
    entry.error = error;
    if (entry.siblings?.length || entry.standbyPromise) {
      const connection = entry.connection;
      entry.connection = null;
      if (connection) void this.acpStream.closeConnection(connection, { closeSession: true, killProcess: true }).catch(() => {});
    } else void this.release(warmSessionId).catch((error) => this.logger.warn({ error: this.errorMessage(error) }, 'ACP cleanup failed'));
  }

  getSnapshot(warmSessionId: UUID): AcpWarmSessionSnapshot | null {
    const entry = this.sessions.get(warmSessionId);
    return entry ? this.toSnapshot(entry) : null;
  }

  heartbeat(warmSessionId: UUID): boolean {
    const entry = this.sessions.get(warmSessionId);
    if (!entry) return false;
    // Observation does not renew the idle TTL. Only explicit ensure/acquire/use does.
    for (const id of entry.siblings ?? []) this.heartbeat(id);
    return true;
  }

  /**
   * Applies a config option (or legacy mode) to the live warm session and refreshes its cached
   * discovery in place. This is how the chat surface loads model-dependent options (reasoning,
   * context window, …) when the user changes the model, without re-warming the session — so the
   * options bar never blanks out into the initial loader.
   */
  async applyConfigOption(
    warmSessionId: UUID,
    change: {
      optionId: string;
      value: string | boolean;
      kind: 'config' | 'mode';
    },
  ): Promise<AcpWarmSessionSnapshot> {
    const entry = this.requireEntry(warmSessionId);
    if (entry.automatic) throw new ConflictException('Lilka Free usa configurações automáticas.');
    if (entry.releaseRequested || entry.status !== 'ready' || !entry.connection) {
      throw new ConflictException(`ACP warm session ${warmSessionId} is not ready (status=${entry.status}).`);
    }
    entry.lastHeartbeatAt = Date.now();
    try {
      entry.discovery = await this.acpStream.applyConfigOptionOnConnection(entry.connection, change);
    } catch (error) {
      this.logger.warn(`ACP warm session applyConfigOption failed warmSessionId="${warmSessionId}": ${this.errorMessage(error)}`);
      throw error;
    }
    return this.toSnapshot(entry);
  }

  async release(warmSessionId: UUID, options: { force?: boolean } = {}): Promise<void> {
    const entry = this.sessions.get(warmSessionId);
    if (!entry) return;

    // The renderer can release a prewarmed session while its connection is
    // already serving a prompt. Defer process termination until the borrower
    // returns it, otherwise the active turn fails mid-stream.
    if (entry.status === 'busy' && !options.force) {
      entry.releaseRequested = true;
      this.logger.info(`Deferring release of busy ACP warm session warmSessionId="${warmSessionId}"`);
      return;
    }

    for (const id of entry.siblings ?? []) await this.release(id, options);
    if (entry.status === 'warming' && entry.warmPromise) {
      entry.releaseRequested = true;
      await entry.warmPromise;
      if (this.sessions.get(warmSessionId) !== entry) return;
    }
    if (entry.closePromise) return entry.closePromise;
    entry.releaseRequested = true;
    entry.closePromise = (async () => {
      try {
        if (entry.connection) await this.acpStream.closeConnection(entry.connection, { closeSession: true, killProcess: true });
      } finally {
        // A failed close must not strand the conversation in "releasing" until restart.
        this.sessions.delete(warmSessionId);
        if (this.keyIndex.get(entry.key) === warmSessionId) this.keyIndex.delete(entry.key);
      }
    })();
    try {
      await entry.closePromise;
    } finally {
      entry.closePromise = undefined;
    }
  }

  private async warmSession(
    entry: WarmSessionEntry,
    agent: AgentEntity,
    input: EnsureAcpWarmSessionInput,
    toolAfterPlan: ResolvedToolAfterPlan,
    conversationAcpOptions: Record<string, unknown> | null,
  ): Promise<AcpWarmSessionSnapshot> {
    try {
      const normalizedProjectId = input.projectId ?? undefined;
      const [{ skills }, selection] = await Promise.all([
        this.capabilityResolver.resolve(input.agentId, normalizedProjectId),
        normalizedProjectId
          ? this.worktrees.getOwnerSelection({
              kind: 'conversation',
              id: input.conversationId,
            })
          : Promise.resolve(null),
      ]);
      const workspaceCwd = selection ? await this.worktrees.resolveExecutionPath('conversation', input.conversationId, selection) : input.workspaceCwd;
      entry.workspaceCwd = workspaceCwd;
      const provider = this.resolvePrimaryProvider(agent);
      if (!provider) {
        throw new Error(`Agent ${agent.id} has no ACP provider configured`);
      }

      this.logger.info(`Warming ACP session warmSessionId="${entry.warmSessionId}" agentId="${input.agentId}" conversationId="${input.conversationId}"`);

      // Per-conversation ACP options take precedence over the agent defaults, so each chat keeps
      // its own model/effort/context/mode selections. Applied via the standard applySavedAcpOptions
      // path by overriding the agent object we hand to openConnection for this session only.
      const sessionAgent = conversationAcpOptions ? ({ ...agent, acpOptions: conversationAcpOptions } as AgentEntity) : agent;

      const open = () =>
        this.acpStream.openConnection({
          agent: sessionAgent,
          abortSignal: AbortSignal.timeout(30_000),
          projectId: normalizedProjectId,
          toolAfterPlan,
          // The server-owned conversation worktree is authoritative. The client still
          // sends workspaceCwd for backwards compatibility, but that path is the Cowork
          // project root and must never replace the isolated chat workspace.
          workspaceCwd,
          skills,
          permittedMcps: this.resolvePermittedMcps(sessionAgent),
          acpCommand: provider.command,
          acpArgs: provider.args?.length ? JSON.stringify(provider.args) : null,
          acpEnv: provider.envData ? JSON.stringify(provider.envData) : null,
        });
      // Readiness inference probes belong strictly to automatic Lilka Free routing.
      // Explicit ACP providers must open their transport so users can inspect and switch
      // models/modes in AcpOptionsBar even when the provider's default model has hit quota.
      await this.maybeProbeFreeReadiness(sessionAgent, provider);
      if (this.shuttingDown || this.sessions.get(entry.warmSessionId) !== entry) throw new Error('ACP selection released during probe');
      const connection = await open();
      // A selection may have been released while initialize/session-new was in flight.
      if (this.sessions.get(entry.warmSessionId) !== entry) {
        await this.acpStream.closeConnection(connection, { closeSession: true, killProcess: true });
        throw new Error('ACP warm session released during initialization');
      }

      entry.connection = connection;
      entry.discovery = this.acpStream.toDiscoveryResult(connection);
      if (!entry.discovery.ok) throw new Error(entry.discovery.error ?? 'ACP discovery failed');
      entry.status = 'ready';
      entry.lastHeartbeatAt = Date.now();

      this.logger.info(`ACP warm session ready warmSessionId="${entry.warmSessionId}"`);
      return this.toSnapshot(entry);
    } catch (error) {
      const message = this.errorMessage(error);
      entry.status = 'error';
      entry.error = message;
      entry.discovery = {
        ok: false,
        error: message,
        configOptions: [],
        modes: null,
        availableCommands: [],
      };
      this.logger.warn(`ACP warm session failed warmSessionId="${entry.warmSessionId}": ${message}`);
      await this.release(entry.warmSessionId);
      return this.toSnapshot(entry);
    }
  }

  private async pruneIdleSessions(): Promise<void> {
    const now = Date.now();
    for (const [warmSessionId, entry] of this.sessions) {
      if (entry.status === 'busy') continue;
      if (now - entry.lastHeartbeatAt > AcpWarmSessionService.IDLE_TTL_MS) {
        this.logger.info(`Pruning idle ACP warm session warmSessionId="${warmSessionId}"`);
        await this.release(warmSessionId);
      }
    }
  }

  private buildKey(input: EnsureAcpWarmSessionInput): string {
    return `${input.projectId ?? 'global'}:${input.conversationId}:${input.agentId}`;
  }

  private async buildFingerprint(
    agent: AgentEntity,
    toolAfterPlan: ResolvedToolAfterPlan = EMPTY_TOOL_AFTER_PLAN,
    projectId?: UUID | null,
    conversationAcpOptions?: Record<string, unknown> | null,
  ): Promise<string> {
    const provider = this.resolvePrimaryProvider(agent);
    const pluginDigests = await this.resolvePluginDigests(agent);
    const customToolConfiguration = await this.resolveCustomToolConfiguration(agent);
    const { skills } = await this.capabilityResolver.resolve(agent.id, projectId ?? agent.scopeProjectId ?? undefined);
    return createHash('sha256')
      .update(
        JSON.stringify({
          agent: {
            name: agent.name,
            systemPrompt: agent.systemPrompt,
            knowledgeLabIds: agent.knowledgeLabIds,
          },
          automaticRouting: Boolean(agent.lilkaFreeRouting),
          skills: skills
            .map((skill) => ({
              id: skill.id,
              name: skill.name,
              description: skill.description,
              files: (skill.files ?? []).map((file) => ({ path: file.path, content: file.content })).sort((a, b) => a.path.localeCompare(b.path)),
            }))
            .sort((a, b) => a.id.localeCompare(b.id)),
          provider: provider
            ? {
                id: provider.id,
                command: provider.command,
                args: provider.args,
                envData: provider.envData,
              }
            : null,
          acpOptions: conversationAcpOptions ?? agent.acpOptions ?? {},
          pluginDigests,
          customToolConfiguration,
          toolAfterPlan,
          toolPermissions: (agent.toolCallPermissions ?? [])
            .filter((permission) => permission.kind === ToolCallPermissionKind.TOOL && permission.tool?.name)
            .map((permission) => ({
              id: permission.toolId,
              name: permission.tool?.name,
              kind: permission.tool?.kind,
              projectId: permission.tool?.projectId,
              ref: permission.tool?.ref,
              runtimeName: permission.tool?.runtimeName,
              version: permission.tool?.version,
              digest: permission.tool?.digest,
              status: permission.tool?.status,
            }))
            .filter(Boolean)
            .sort((a, b) => String(a.id).localeCompare(String(b.id))),
          mcpPermissions: (agent.toolCallPermissions ?? [])
            .filter((permission) => permission.kind === ToolCallPermissionKind.MCP && permission.mcp?.name)
            .map((permission) => {
              const mcp = permission.mcp!;
              return {
                name: mcp.name,
                transport: mcp.transport,
                command: mcp.command,
                args: mcp.args,
                url: mcp.url,
                envData: mcp.envData,
              };
            })
            .sort((a, b) => a.name.localeCompare(b.name)),
          capabilityModes: {
            toolUseMode: agent.toolUseMode,
            mcpUseMode: agent.mcpUseMode,
            skillUseMode: agent.skillUseMode,
          },
        }),
      )
      .digest('hex');
  }

  private async resolveCustomToolConfiguration(agent: AgentEntity): Promise<unknown[]> {
    const tools = (agent.toolCallPermissions ?? []).flatMap((permission) =>
      permission.kind === ToolCallPermissionKind.TOOL && permission.tool?.kind === 'custom' && permission.tool.projectId && permission.tool.ref
        ? [{ projectId: permission.tool.projectId, ref: permission.tool.ref }]
        : [],
    );
    if (!tools.length || !this.moduleRef) return [];
    try {
      const { DataSource } = await import('typeorm');
      const dataSource = this.moduleRef.get(DataSource, { strict: false });
      const rows = await Promise.all(
        tools.map(async (tool) => {
          const [secrets, bindings, approvals] = await Promise.all([
            dataSource.query('SELECT name, updatedAt FROM custom_tool_secret WHERE projectId = ? AND toolRef = ? ORDER BY name', [tool.projectId, tool.ref]),
            dataSource.query(
              'SELECT requirementRef, mcpId, updatedAt FROM custom_tool_mcp_binding WHERE projectId = ? AND toolRef = ? ORDER BY requirementRef',
              [tool.projectId, tool.ref],
            ),
            dataSource.query('SELECT version, digest, approvedAt FROM custom_tool_approval WHERE projectId = ? AND toolRef = ? ORDER BY version, digest', [
              tool.projectId,
              tool.ref,
            ]),
          ]);
          return { ...tool, secrets, bindings, approvals };
        }),
      );
      return rows.sort((a, b) => `${a.projectId}:${a.ref}`.localeCompare(`${b.projectId}:${b.ref}`));
    } catch {
      return tools.sort((a, b) => `${a.projectId}:${a.ref}`.localeCompare(`${b.projectId}:${b.ref}`));
    }
  }

  private async resolvePluginDigests(agent: AgentEntity): Promise<string[]> {
    if (!this.moduleRef) return [];
    const capabilityIds = (agent.toolCallPermissions ?? []).flatMap((permission) => {
      if (permission.kind === ToolCallPermissionKind.MCP && permission.mcp?.originCapabilityId) return [permission.mcp.originCapabilityId];
      if (permission.kind === ToolCallPermissionKind.SKILL && permission.skill?.originCapabilityId) return [permission.skill.originCapabilityId];
      return [];
    });
    if (!capabilityIds.length) return [];
    try {
      const { DataSource } = await import('typeorm');
      const dataSource = this.moduleRef.get(DataSource, { strict: false });
      const placeholders = capabilityIds.map(() => '?').join(',');
      const rows = (await dataSource.query(
        `SELECT DISTINCT version.digest AS digest FROM native_plugin_component component JOIN native_plugin_version version ON version.id = component.versionId WHERE component.id IN (${placeholders}) ORDER BY version.digest`,
        capabilityIds,
      )) as Array<{ digest: string }>;
      return rows.map((row) => row.digest);
    } catch {
      return [];
    }
  }

  /**
   * Reads the per-conversation ACP option selections. These take precedence over the agent's
   * defaults so each chat keeps its own model/effort/context/mode choices. Returns null when the
   * conversation has none, letting callers fall back to the agent defaults.
   */
  private async resolveConversationAcpOptions(conversationId: UUID): Promise<Record<string, unknown> | null> {
    if (!this.moduleRef) return null;
    try {
      const { DataSource } = await import('typeorm');
      const dataSource = this.moduleRef.get(DataSource, { strict: false });
      const rows = (await dataSource.query('SELECT acpOptions FROM conversation_entity WHERE id = ? LIMIT 1', [conversationId])) as Array<{
        acpOptions: string | null;
      }>;
      const raw = rows[0]?.acpOptions;
      if (!raw) return null;
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0 ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  private resolvePrimaryProvider(agent: AgentEntity): {
    id?: string;
    name?: string;
    command: string;
    args?: string[];
    envData?: Record<string, string>;
  } | null {
    const sequenceProvider = agent.resolvedExecutionSequence?.find((entry) => entry.type === 'acp')?.entity as
      | {
          id?: string;
          name?: string;
          command?: string;
          args?: string[];
          envData?: Record<string, string>;
        }
      | undefined;
    if (sequenceProvider?.command) {
      return {
        id: sequenceProvider.id,
        name: sequenceProvider.name,
        command: sequenceProvider.command,
        args: sequenceProvider.args,
        envData: sequenceProvider.envData,
      };
    }
    if (agent.acpProvider) return agent.acpProvider;
    if (agent.acpCommand) {
      return {
        command: agent.acpCommand,
        args: agent.acpArgs ? JSON.parse(agent.acpArgs) : undefined,
        envData: agent.acpEnv ? JSON.parse(agent.acpEnv) : undefined,
      };
    }
    return null;
  }

  private resolvePermittedMcps(agent: AgentEntity): AcpPermittedMcp[] {
    return (agent.toolCallPermissions ?? []).flatMap((permission) => {
      if (permission.kind !== ToolCallPermissionKind.MCP || !permission.mcp) return [];
      const mcp = permission.mcp;
      return [
        {
          name: mcp.name,
          transport: mcp.transport,
          command: mcp.command,
          args: mcp.args,
          url: mcp.url,
          envData: mcp.envData,
        },
      ];
    });
  }

  private requireEntry(warmSessionId: UUID): WarmSessionEntry {
    const entry = this.sessions.get(warmSessionId);
    if (!entry) throw new NotFoundException(`ACP warm session not found: ${warmSessionId}`);
    return entry;
  }

  private toSnapshot(entry: WarmSessionEntry): AcpWarmSessionSnapshot {
    return {
      readiness: this.readiness?.reports(),
      warmSessionId: entry.warmSessionId,
      providerId: entry.providerId,
      providerName: entry.providerName,
      status: entry.status,
      ok: entry.discovery.ok,
      error: entry.discovery.error ?? entry.error ?? null,
      configOptions: entry.discovery.configOptions,
      modes: entry.discovery.modes,
      availableCommands: entry.discovery.availableCommands,
    };
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
