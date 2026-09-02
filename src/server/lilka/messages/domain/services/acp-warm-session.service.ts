import { createHash, randomUUID } from 'node:crypto';
import { Injectable, NotFoundException, type OnModuleDestroy, Optional } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { WorktreeService } from '@/server/lilka/worktrees/domain/services/worktree.service';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { AcpDiscoveryResult, AcpLiveConnectionHandle, AcpPermittedMcp } from '../contracts/acp-stream.port';
import { AcpStreamPort } from '../contracts/acp-stream.port';
import { AgentContract } from '../contracts/agent.contract';
import { AgentCapabilityResolverService } from './agent-capability-resolver.service';

export type AcpWarmSessionStatus = 'warming' | 'ready' | 'busy' | 'error';

export type EnsureAcpWarmSessionInput = {
  projectId: UUID;
  conversationId: UUID;
  agentId: UUID;
  workspaceCwd?: string;
};

export type AcpWarmSessionSnapshot = {
  warmSessionId: UUID;
  status: AcpWarmSessionStatus;
  ok: boolean;
  error?: string | null;
  configOptions: AcpDiscoveryResult['configOptions'];
  modes: AcpDiscoveryResult['modes'];
  availableCommands: AcpDiscoveryResult['availableCommands'];
};

type WarmSessionEntry = {
  warmSessionId: UUID;
  key: string;
  status: AcpWarmSessionStatus;
  fingerprint: string;
  connection: AcpLiveConnectionHandle | null;
  discovery: AcpDiscoveryResult;
  lastHeartbeatAt: number;
  warmPromise: Promise<AcpWarmSessionSnapshot> | null;
  releaseRequested: boolean;
  error?: string;
};

@Injectable()
export class AcpWarmSessionService implements OnModuleDestroy {
  private static readonly IDLE_TTL_MS = 90_000;
  private readonly sessions = new Map<UUID, WarmSessionEntry>();
  private readonly keyIndex = new Map<string, UUID>();
  private readonly cleanupTimer: ReturnType<typeof setInterval>;

  constructor(
    private readonly acpStream: AcpStreamPort,
    private readonly agentService: AgentContract,
    private readonly capabilityResolver: AgentCapabilityResolverService,
    private readonly worktrees: WorktreeService,
    @InjectPinoLogger(AcpWarmSessionService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {
    this.cleanupTimer = setInterval(() => void this.pruneIdleSessions(), 30_000);
  }

  onModuleDestroy(): void {
    clearInterval(this.cleanupTimer);
    for (const sessionId of [...this.sessions.keys()]) {
      void this.release(sessionId);
    }
  }

  async ensure(input: EnsureAcpWarmSessionInput): Promise<AcpWarmSessionSnapshot> {
    const key = this.buildKey(input);
    const agent = await this.agentService.queryAgentById(input.agentId);
    const useRtk = await this.resolveProjectRtkPreference(input.projectId);
    const fingerprint = await this.buildFingerprint(agent, useRtk);

    const existingId = this.keyIndex.get(key);
    if (existingId) {
      const existing = this.sessions.get(existingId);
      if (existing && existing.fingerprint === fingerprint) {
        existing.lastHeartbeatAt = Date.now();
        if (existing.status === 'warming' && existing.warmPromise) {
          return existing.warmPromise;
        }
        if (existing.status === 'ready' || existing.status === 'busy') {
          return this.toSnapshot(existing);
        }
      }
      await this.release(existingId);
    }

    const warmSessionId = randomUUID() as UUID;
    const entry: WarmSessionEntry = {
      warmSessionId,
      key,
      status: 'warming',
      fingerprint,
      connection: null,
      discovery: { ok: false, configOptions: [], modes: null, availableCommands: [] },
      lastHeartbeatAt: Date.now(),
      warmPromise: null,
      releaseRequested: false,
    };
    this.sessions.set(warmSessionId, entry);
    this.keyIndex.set(key, warmSessionId);

    entry.warmPromise = this.warmSession(entry, agent, input, useRtk).finally(() => {
      entry.warmPromise = null;
    });

    return entry.warmPromise;
  }

  acquire(warmSessionId: UUID): AcpLiveConnectionHandle {
    const entry = this.requireEntry(warmSessionId);
    if (entry.status !== 'ready' || !entry.connection) {
      throw new Error(`ACP warm session ${warmSessionId} is not ready (status=${entry.status})`);
    }
    entry.status = 'busy';
    entry.lastHeartbeatAt = Date.now();
    return entry.connection;
  }

  releaseAcquire(warmSessionId: UUID): void {
    const entry = this.sessions.get(warmSessionId);
    if (!entry) return;
    if (entry.status === 'busy' && entry.connection) {
      if (entry.releaseRequested) {
        entry.status = 'ready';
        void this.release(warmSessionId);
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
    void this.release(warmSessionId);
  }

  heartbeat(warmSessionId: UUID): void {
    const entry = this.sessions.get(warmSessionId);
    if (!entry) throw new NotFoundException(`ACP warm session not found: ${warmSessionId}`);
    entry.lastHeartbeatAt = Date.now();
  }

  async release(warmSessionId: UUID): Promise<void> {
    const entry = this.sessions.get(warmSessionId);
    if (!entry) return;

    // The renderer can release a prewarmed session while its connection is
    // already serving a prompt. Defer process termination until the borrower
    // returns it, otherwise the active turn fails mid-stream.
    if (entry.status === 'busy') {
      entry.releaseRequested = true;
      this.logger.info(`Deferring release of busy ACP warm session warmSessionId="${warmSessionId}"`);
      return;
    }

    this.sessions.delete(warmSessionId);
    if (this.keyIndex.get(entry.key) === warmSessionId) {
      this.keyIndex.delete(entry.key);
    }

    if (entry.connection) {
      try {
        await this.acpStream.closeConnection(entry.connection, { closeSession: true, killProcess: true });
      } catch (error) {
        this.logger.warn(`Failed to close ACP warm session ${warmSessionId}: ${this.errorMessage(error)}`);
      }
    }
  }

  private async warmSession(entry: WarmSessionEntry, agent: AgentEntity, input: EnsureAcpWarmSessionInput, useRtk: boolean): Promise<AcpWarmSessionSnapshot> {
    try {
      const [{ skills }, selection] = await Promise.all([
        this.capabilityResolver.resolve(input.agentId, input.projectId),
        this.worktrees.getOwnerSelection({ kind: 'conversation', id: input.conversationId }),
      ]);
      const workspaceCwd = selection ? await this.worktrees.resolveExecutionPath('conversation', input.conversationId, selection) : input.workspaceCwd;
      const provider = this.resolvePrimaryProvider(agent);
      if (!provider) {
        throw new Error(`Agent ${agent.id} has no ACP provider configured`);
      }

      this.logger.info(`Warming ACP session warmSessionId="${entry.warmSessionId}" agentId="${input.agentId}" conversationId="${input.conversationId}"`);

      const connection = await this.acpStream.openConnection({
        agent,
        projectId: input.projectId,
        useRtk,
        // The server-owned conversation worktree is authoritative. The client still
        // sends workspaceCwd for backwards compatibility, but that path is the Cowork
        // project root and must never replace the isolated chat workspace.
        workspaceCwd,
        skills,
        permittedMcps: this.resolvePermittedMcps(agent),
        acpCommand: provider.command,
        acpArgs: provider.args?.length ? JSON.stringify(provider.args) : null,
        acpEnv: provider.envData ? JSON.stringify(provider.envData) : null,
      });

      entry.connection = connection;
      entry.discovery = this.acpStream.toDiscoveryResult(connection);
      entry.status = 'ready';
      entry.lastHeartbeatAt = Date.now();

      this.logger.info(`ACP warm session ready warmSessionId="${entry.warmSessionId}"`);
      return this.toSnapshot(entry);
    } catch (error) {
      const message = this.errorMessage(error);
      entry.status = 'error';
      entry.error = message;
      entry.discovery = { ok: false, error: message, configOptions: [], modes: null, availableCommands: [] };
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
    return `${input.projectId}:${input.conversationId}:${input.agentId}`;
  }

  private async buildFingerprint(agent: AgentEntity, useRtk = false): Promise<string> {
    const provider = this.resolvePrimaryProvider(agent);
    const pluginDigests = await this.resolvePluginDigests(agent);
    return createHash('sha256')
      .update(
        JSON.stringify({
          provider: provider ? { command: provider.command, args: provider.args, envData: provider.envData } : null,
          acpOptions: agent.acpOptions ?? {},
          pluginDigests,
          useRtk,
        }),
      )
      .digest('hex');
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

  private async resolveProjectRtkPreference(projectId: UUID): Promise<boolean> {
    if (!this.moduleRef) return false;
    try {
      const projects = this.moduleRef.get(ProjectRepository, { strict: false });
      return (await projects.findById(projectId))?.useRtk ?? false;
    } catch {
      return false;
    }
  }

  private resolvePrimaryProvider(agent: AgentEntity): { command: string; args?: string[]; envData?: Record<string, string> } | null {
    const sequenceProvider = agent.resolvedExecutionSequence?.find((entry) => entry.type === 'acp')?.entity as
      | { command?: string; args?: string[]; envData?: Record<string, string> }
      | undefined;
    if (sequenceProvider?.command) {
      return { command: sequenceProvider.command, args: sequenceProvider.args, envData: sequenceProvider.envData };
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
      return [{ name: mcp.name, transport: mcp.transport, command: mcp.command, args: mcp.args, url: mcp.url, envData: mcp.envData }];
    });
  }

  private requireEntry(warmSessionId: UUID): WarmSessionEntry {
    const entry = this.sessions.get(warmSessionId);
    if (!entry) throw new NotFoundException(`ACP warm session not found: ${warmSessionId}`);
    return entry;
  }

  private toSnapshot(entry: WarmSessionEntry): AcpWarmSessionSnapshot {
    return {
      warmSessionId: entry.warmSessionId,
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
