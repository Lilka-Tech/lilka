import { rm } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  RunnerExecutionPort,
  type RunnerExecutionResult,
  type RunnerModelUsageRecorder,
} from '@/server/apps/coding-agents/runner/domain/runner-execution.port';
import { assertTrustedRunnerJob } from '@/server/apps/coding-agents/runner/domain/runner-trust-policy';
import type { CloudJobEnvelope } from '@/server/shared/cloud/cloud-job.contract';
import { redactCloudValue } from '@/server/shared/cloud/cloud-redaction';
import { CloudHarnessSessionRepository } from '../domain/repositories/cloud-harness-session.repository';
import { CloudHarnessMcpBridge } from '../domain/services/cloud-harness-mcp.bridge';
import { CloudHarnessMcpRegistry } from '../domain/services/cloud-harness-mcp.registry';
import { CloudHarnessMcpToolAdapterRegistry, filterMcpRegistryByAgentRefs, mergeCloudToolAdapters } from '../domain/services/cloud-harness-tool.registry';
import { CloudHarnessTraversalService } from '../kernel/cloud-harness-traversal.service';
import { CloudHarnessContextLoader } from './cloud-harness-context.loader';

@Injectable()
export class CloudHarnessExecutionService extends RunnerExecutionPort {
  constructor(
    private readonly database: DataSource,
    private readonly contextLoader: CloudHarnessContextLoader,
    private readonly sessions: CloudHarnessSessionRepository,
    private readonly traversal: CloudHarnessTraversalService,
    private readonly mcpRegistry: CloudHarnessMcpRegistry,
    private readonly mcpBridge: CloudHarnessMcpBridge,
    private readonly mcpToolRegistry: CloudHarnessMcpToolAdapterRegistry,
  ) {
    super();
  }

  async execute(job: CloudJobEnvelope, signal: AbortSignal, recordUsage?: RunnerModelUsageRecorder): Promise<RunnerExecutionResult> {
    assertTrustedRunnerJob(job);
    if (signal.aborted) throw new Error('Execution aborted');
    const startedAt = Date.now();
    const context = await this.contextLoader.load(job);
    let workspaceRef: string | null = null;
    let sessionId: string | null = null;
    let mcpSession: Awaited<ReturnType<CloudHarnessMcpBridge['openSession']>> | null = null;
    try {
      workspaceRef = context.bundleRef ? await this.contextLoader.materializeBundle(context.bundleRef, context.publisherId) : null;
      const snapshot = context.snapshot ?? (workspaceRef ? await this.contextLoader.resolveSnapshotFromWorkspace(workspaceRef, context.manifest.target) : null);
      if (!snapshot) throw new Error('Cloud harness snapshot is unavailable');

      const bundleTools = workspaceRef
        ? await this.contextLoader.buildTools(workspaceRef, {
            manifest: context.manifest,
            secrets: context.secrets,
          })
        : context.tools;
      const session = await this.sessions.bootstrap({
        runId: job.runId,
        taskId: context.taskId,
        projectId: context.projectId,
        bundleDigest: job.artifactDigest,
        workspaceRef: workspaceRef ?? 'inline-snapshot',
      });
      sessionId = session.id;

      const loadedMcpRegistry = workspaceRef ? await this.mcpRegistry.loadFromWorkspace(workspaceRef) : { mcps: new Map(), agentMcpRefs: new Map() };
      const mcpRegistrySnapshot = filterMcpRegistryByAgentRefs(
        loadedMcpRegistry,
        snapshot.steps.map((step) => step.agentRef),
      );
      if (mcpRegistrySnapshot.mcps.size) {
        mcpSession = await this.mcpBridge.openSession({
          registry: mcpRegistrySnapshot,
          secrets: context.secrets,
          allowedHosts: context.allowedHosts,
          signal,
        });
      }

      let modelCalls = 0;
      const result = await this.traversal.execute({
        snapshot,
        input: context.input,
        model: {
          generate: async (request) => {
            const call = ++modelCalls;
            const response = await context.model.generate(request);
            if (response.usage && recordUsage) await recordUsage(call, response.usage);
            return response;
          },
        },
        tools: bundleTools,
        knownSecrets: context.knownSecrets,
        resolveTools: mcpSession
          ? (step) => {
              const session = mcpSession;
              if (!session) throw new Error('MCP session is unavailable');
              return mergeCloudToolAdapters(bundleTools, this.mcpToolRegistry.buildForAgent(session, mcpRegistrySnapshot, step.agentRef, signal));
            }
          : undefined,
        signal,
        taskId: context.taskId,
        cloudRunId: job.runId,
        projectId: context.projectId,
        agencyId: context.agencyId,
        sessionId: session.id,
        emit: async (type, payload) => {
          await this.recordRunEvent(job.runId, type, payload, context.knownSecrets);
        },
      });

      await this.sessions.updateStatus(session.id, 'completed');
      const usage = this.accumulateUsage(result.trace, startedAt);
      const bytes = new TextEncoder().encode(
        JSON.stringify({
          output: result.output,
          trace: result.trace,
          taskOutcome: result.taskOutcome,
          bypasses: result.bypasses,
        }),
      );
      return {
        status: 'succeeded',
        outcome: {
          output: result.output,
          taskOutcome: result.taskOutcome,
          bypasses: result.bypasses,
        },
        usage,
        artifacts: [{ name: 'result.json', mimeType: 'application/json', bytes }],
      };
    } catch (error) {
      if (sessionId) {
        await this.sessions.updateStatus(sessionId, signal.aborted ? 'cancelled' : 'failed');
      }
      throw error;
    } finally {
      if (mcpSession) await mcpSession.close().catch(() => undefined);
      if (workspaceRef && workspaceRef !== 'inline-snapshot') {
        await rm(workspaceRef, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }

  private accumulateUsage(trace: Array<Record<string, unknown>>, startedAt: number): Record<string, number> {
    return trace.reduce<Record<string, number>>(
      (total, item) => {
        const values = item.usage as Record<string, unknown>;
        for (const [key, value] of Object.entries(values ?? {})) {
          if (typeof value === 'number' && Number.isFinite(value)) total[key] = (total[key] ?? 0) + value;
        }
        return total;
      },
      { durationMs: Date.now() - startedAt },
    );
  }

  private async recordRunEvent(runId: string, type: string, payload: Record<string, unknown>, knownSecrets: string[]): Promise<void> {
    const sanitized = redactCloudValue(payload, knownSecrets);
    const body = JSON.stringify(sanitized);
    const maxBytes = Number(process.env.CLOUD_RUN_EVENT_MAX_BYTES ?? 16_384);
    const maxEvents = Number(process.env.CLOUD_RUN_EVENT_LIMIT ?? 10_000);
    if (Buffer.byteLength(body) > maxBytes) throw new Error('Cloud run event exceeds log size limit');
    await this.database.transaction(async (manager) => {
      await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [runId]);
      const inserted = await manager.query(
        `INSERT INTO cloud_run_event (id, "runId", sequence, type, payload, "occurredAt")
         SELECT gen_random_uuid(), $1, COALESCE(MAX(sequence), 0) + 1, $2, $3, now()
           FROM cloud_run_event WHERE "runId" = $1
         HAVING COUNT(*) < $4 RETURNING id`,
        [runId, type, body, maxEvents],
      );
      const count = Array.isArray(inserted) ? (Array.isArray(inserted[0]) ? inserted[0].length : inserted.length) : 0;
      if (!count) throw new Error('Cloud run event limit exceeded');
    });
  }
}
