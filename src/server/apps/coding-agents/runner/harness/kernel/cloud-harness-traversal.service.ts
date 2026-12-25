import { Injectable } from '@nestjs/common';
import type { CloudModelAdapter, CloudRuntimeSnapshot, CloudRuntimeStep, CloudToolAdapter } from '@/server/apps/coding-agents/cloud/domain/cloud-runtime';
import {
  executeHarnessAgencySequence,
  executeHarnessAgentSnapshot,
  snapshotEntryStepId,
  snapshotToExecutableSteps,
} from '@/server/apps/coding-agents/runner/harness/kernel/engine';
import type { HarnessAgentStepExecutor, HarnessTraversalResult } from '@/server/apps/coding-agents/runner/harness/kernel/engine/types';
import { CloudHarnessCheckpointRepository } from '../domain/repositories/cloud-harness-checkpoint.repository';
import { mergeCloudToolAdapters } from '../domain/services/cloud-harness-tool.registry';
import { attachHarnessRuntimeCallbacks, createCloudHarnessRuntime } from './cloud-execution-runtime';
import { runCloudAgentStepWithTools } from './cloud-harness-agent-step.runner';
import { CloudHarnessProgressPublisher } from './cloud-harness-progress.publisher';

export type CloudHarnessTraversalInput = {
  snapshot: CloudRuntimeSnapshot;
  input: unknown;
  model: CloudModelAdapter;
  tools: Map<string, CloudToolAdapter>;
  resolveTools?: (step: CloudRuntimeStep) => Map<string, CloudToolAdapter>;
  signal?: AbortSignal;
  taskId: string;
  cloudRunId: string;
  projectId: string;
  agencyId: string;
  sessionId: string;
  knownSecrets?: string[];
  emit?: (type: string, payload: Record<string, unknown>) => Promise<void>;
};

const ALWAYS_ALLOWED_STEP_TOOLS = new Set(['send_task', 'call_tool', 'list_tools', 'search_tools', 'execute_tools', 'execute_tool']);

function isStepToolAllowed(name: string, allowedSet: ReadonlySet<string>): boolean {
  return allowedSet.has(name) || ALWAYS_ALLOWED_STEP_TOOLS.has(name) || name.startsWith('mcp:');
}

export type CloudHarnessTraversalResult = HarnessTraversalResult;

@Injectable()
export class CloudHarnessTraversalService {
  constructor(
    private readonly progress: CloudHarnessProgressPublisher,
    private readonly checkpoints: CloudHarnessCheckpointRepository,
  ) {}

  async execute(input: CloudHarnessTraversalInput): Promise<CloudHarnessTraversalResult> {
    const serializedInput = typeof input.input === 'string' ? input.input : JSON.stringify(input.input);
    const steps = snapshotToExecutableSteps(input.snapshot, input.agencyId);
    const progressSink = this.progress.createSink(input.cloudRunId, input.emit);
    const runtime = attachHarnessRuntimeCallbacks(
      createCloudHarnessRuntime({
        taskId: input.taskId,
        cloudRunId: input.cloudRunId,
        projectId: input.projectId,
        agencyId: input.agencyId,
        input: serializedInput,
        abortSignal: input.signal ?? new AbortController().signal,
        persistStepExecutions: async (records) => {
          const latest = records.at(-1);
          if (!latest) return;
          await this.checkpoints.save({ sessionId: input.sessionId, stepId: latest.stepId, payload: { stepExecutions: records } });
        },
      }),
      {
        onStepStart: async (step, attempt) => this.progress.publishStepStart(progressSink, step, attempt),
        onStepComplete: async (step, attempt, _input, output) => this.progress.publishStepComplete(progressSink, step, attempt, output),
        onStepFailed: async (step, attempt, error) => this.progress.publishStepFailed(progressSink, step, attempt, error),
        onQualityGate: async (step, result, attempt) => this.progress.publishQualityGateResult(progressSink, step, result, attempt),
        checkpoint: async (stepId, payload) => {
          await this.checkpoints.save({ sessionId: input.sessionId, stepId, payload });
        },
      },
    );

    const executeAgentStep = this.createAgentStepExecutor(input);

    try {
      if (input.snapshot.kind === 'agent') {
        const step = steps[0];
        if (!step) throw new Error('Harness agent snapshot is missing its executable step');
        return await executeHarnessAgentSnapshot({
          runtime,
          step,
          promptInput: `${step.description ?? step.name}\nInput: ${serializedInput}`,
          systemPrompt: input.snapshot.systemPrompt,
          executeAgentStep,
        });
      }

      return await executeHarnessAgencySequence({
        runtime,
        steps,
        initialInput: serializedInput,
        systemPrompt: input.snapshot.systemPrompt,
        entryStepId: snapshotEntryStepId(input.snapshot),
        executeAgentStep,
        supportsParallel: false,
        supportsSubAgency: false,
      });
    } catch (error) {
      const activeStep = steps.find((step) => !runtime.completedStepIds.has(step.id)) ?? steps[0];
      if (activeStep) await this.progress.publishStepFailed(progressSink, activeStep, runtime.attemptsByStep.get(activeStep.id) ?? 1, error);
      throw error;
    }
  }

  private createAgentStepExecutor(input: CloudHarnessTraversalInput): HarnessAgentStepExecutor {
    return async ({ step, promptInput, systemPrompt, forceSendTaskHandoff }) => {
      const cloudStep = input.snapshot.steps.find((candidate) => candidate.id === step.id);
      const stepTools = cloudStep
        ? this.filterStepTools(mergeCloudToolAdapters(input.tools, input.resolveTools?.(cloudStep) ?? new Map()), cloudStep)
        : input.tools;
      if (input.snapshot.kind === 'agency') {
        stepTools.set('send_task', {
          call: async (_name, toolInput) => toolInput,
        });
      }
      if (cloudStep?.tool && !stepTools.has(cloudStep.tool.name)) {
        throw new Error(`runtime capability missing: ${cloudStep.tool.name}`);
      }
      if (cloudStep?.tool) {
        const tool = stepTools.get(cloudStep.tool.name);
        const toolResult = tool ? await tool.call(cloudStep.tool.name, cloudStep.tool.input) : undefined;
        if (toolResult !== undefined) {
          promptInput = `${promptInput}\nTool: ${JSON.stringify(toolResult)}`;
        }
      }
      return runCloudAgentStepWithTools({
        model: input.model,
        systemPrompt: cloudStep?.agentSystemPrompt?.trim() || systemPrompt,
        promptInput,
        stepTools,
        signal: input.signal,
        modelRequirement: cloudStep?.modelRequirement,
        forceSendTaskHandoff,
        knownSecrets: input.knownSecrets,
      });
    };
  }

  private filterStepTools(tools: Map<string, CloudToolAdapter>, step: CloudRuntimeStep): Map<string, CloudToolAdapter> {
    const allowed = step.allowedToolRefs;
    if (!allowed || allowed.length === 0) return tools;
    const allowedSet = new Set(allowed);
    const filtered = new Map<string, CloudToolAdapter>();
    for (const [name, adapter] of tools) {
      if (isStepToolAllowed(name, allowedSet)) {
        filtered.set(name, adapter);
      }
    }
    return filtered;
  }
}
