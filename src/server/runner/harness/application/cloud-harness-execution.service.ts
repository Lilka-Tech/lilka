import { rm } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import { CloudTaskProjectionService } from '@/server/api/cloud-tasks/domain/services/cloud-task-projection.service';
import { redactCloudValue } from '@/server/shared/cloud/cloud-redaction';
import type { CloudJobEnvelope } from '@/server/shared/cloud/cloud-job.contract';
import { RunnerExecutionPort, type RunnerExecutionResult } from '@/server/runner/domain/runner-execution.port';
import { CloudHarnessContextLoader } from './cloud-harness-context.loader';
import { CloudHarnessSessionRepository } from '../domain/repositories/cloud-harness-session.repository';
import { CloudHarnessMcpBridge } from '../domain/services/cloud-harness-mcp.bridge';
import { CloudHarnessMcpRegistry } from '../domain/services/cloud-harness-mcp.registry';
import { CloudHarnessMcpToolAdapterRegistry, mergeCloudToolAdapters } from '../domain/services/cloud-harness-tool.registry';
import { CloudHarnessTraversalService } from '../kernel/cloud-harness-traversal.service';

@Injectable()
export class CloudHarnessExecutionService extends RunnerExecutionPort {
  constructor(
    private readonly contextLoader: CloudHarnessContextLoader,
    private readonly sessions: CloudHarnessSessionRepository,
    private readonly traversal: CloudHarnessTraversalService,
    private readonly cloudTasks: CloudTaskProjectionService,
    private readonly mcpRegistry: CloudHarnessMcpRegistry,
    private readonly mcpBridge: CloudHarnessMcpBridge,
    private readonly mcpToolRegistry: CloudHarnessMcpToolAdapterRegistry,
  ) {
    super();
  }

  async execute(job: CloudJobEnvelope, signal: AbortSignal): Promise<RunnerExecutionResult> {
    if (signal.aborted) throw new Error('Execution aborted');
    const startedAt = Date.now();
    const context = await this.contextLoader.load(job);
    let workspaceRef: string | null = null;
    let sessionId: string | null = null;
    let mcpSession: Awaited<ReturnType<CloudHarnessMcpBridge['openSession']>> | null = null;
    try {
      workspaceRef = context.bundleRef ? await this.contextLoader.materializeBundle(context.bundleRef, context.publisherId) : null;
      const bundleTools = workspaceRef
        ? await this.contextLoader.buildTools(workspaceRef, { manifest: context.manifest, secrets: context.secrets })
        : context.tools;
      const session = await this.sessions.bootstrap({
        runId: job.runId,
        taskId: context.taskId,
        projectId: context.projectId,
        bundleDigest: job.artifactDigest,
        workspaceRef: workspaceRef ?? 'inline-snapshot',
      });
      sessionId = session.id;

      const mcpRegistrySnapshot = workspaceRef ? await this.mcpRegistry.loadFromWorkspace(workspaceRef) : { mcps: new Map(), agentMcpRefs: new Map() };
      if (mcpRegistrySnapshot.mcps.size) {
        mcpSession = await this.mcpBridge.openSession({
          registry: mcpRegistrySnapshot,
          secrets: context.secrets,
          allowedHosts: context.allowedHosts,
          signal,
        });
      }

      const result = await this.traversal.execute({
        snapshot: context.snapshot,
        input: context.input,
        model: context.model,
        tools: bundleTools,
        resolveTools: mcpSession
          ? (step) => mergeCloudToolAdapters(bundleTools, this.mcpToolRegistry.buildForAgent(mcpSession!, mcpRegistrySnapshot, step.agentRef))
          : undefined,
        signal,
        taskId: context.taskId,
        cloudRunId: job.runId,
        projectId: context.projectId,
        agencyId: context.agencyId,
        sessionId: session.id,
        emit: async (type, payload) => {
          await this.recordRunEvent(job.runId, type, payload, context.knownSecrets);
          if (type === 'step.completed' && typeof payload.output === 'string') {
            await this.cloudTasks.appendAgentComment({
              cloudRunId: job.runId,
              stepId: typeof payload.stepId === 'string' ? payload.stepId : null,
              body: payload.output,
            });
          }
        },
      });

      await this.sessions.updateStatus(session.id, 'completed');
      const usage = this.accumulateUsage(result.trace, startedAt);
      const bytes = new TextEncoder().encode(JSON.stringify({ output: result.output, trace: result.trace }));
      return {
        status: 'succeeded',
        outcome: { output: result.output },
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
    void runId;
    void type;
    void sanitized;
  }
}
