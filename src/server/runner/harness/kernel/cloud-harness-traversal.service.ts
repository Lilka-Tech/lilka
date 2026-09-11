import { Injectable } from '@nestjs/common';
import type { CloudModelAdapter, CloudRuntimeSnapshot, CloudRuntimeStep, CloudToolAdapter } from '@/server/api/cloud/domain/cloud-runtime';
import { mergeCloudToolAdapters } from '../domain/services/cloud-harness-tool.registry';
import {
  executeHarnessAgencySequence,
  executeHarnessAgentSnapshot,
  parseSendTasksFromModelOutput,
  snapshotEntryStepId,
  snapshotToExecutableSteps,
} from '@/server/shared/harness-kernel';
import type { HarnessAgentStepExecutor, HarnessTraversalResult } from '@/server/shared/harness-kernel/types';
import { CloudHarnessCheckpointRepository } from '../domain/repositories/cloud-harness-checkpoint.repository';
import { attachHarnessRuntimeCallbacks, createCloudHarnessRuntime } from './cloud-execution-runtime';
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
  emit?: (type: string, payload: Record<string, unknown>) => Promise<void>;
};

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

    if (input.snapshot.kind === 'agent') {
      const step = steps[0];
      if (!step) throw new Error('Harness agent snapshot is missing its executable step');
      return executeHarnessAgentSnapshot({
        runtime,
        step,
        promptInput: `${step.description ?? step.name}\nInput: ${serializedInput}`,
        systemPrompt: input.snapshot.systemPrompt,
        executeAgentStep,
      });
    }

    return executeHarnessAgencySequence({
      runtime,
      steps,
      initialInput: serializedInput,
      systemPrompt: input.snapshot.systemPrompt,
      entryStepId: snapshotEntryStepId(input.snapshot),
      executeAgentStep,
      supportsParallel: false,
      supportsSubAgency: false,
    });
  }

  private createAgentStepExecutor(input: CloudHarnessTraversalInput): HarnessAgentStepExecutor {
    return async ({ step, promptInput, systemPrompt, forceSendTaskHandoff }) => {
      if (input.signal?.aborted) throw new Error('Harness runtime execution aborted');
      const cloudStep = input.snapshot.steps.find((candidate) => candidate.id === step.id);
      const stepTools = cloudStep ? mergeCloudToolAdapters(input.tools, input.resolveTools?.(cloudStep) ?? new Map()) : input.tools;
      if (cloudStep?.tool && !stepTools.has(cloudStep.tool.name)) {
        throw new Error(`runtime capability missing: ${cloudStep.tool.name}`);
      }
      let toolResult: unknown;
      if (cloudStep?.tool) {
        const tool = stepTools.get(cloudStep.tool.name);
        toolResult = tool ? await tool.call(cloudStep.tool.name, cloudStep.tool.input) : undefined;
      }
      const routingHint = forceSendTaskHandoff
        ? '\n\nRespond with JSON containing sendTasks: [{ instruction, targetStepId, label? }].'
        : '\n\nWhen routing forward, include JSON: { "sendTasks": [{ "instruction": "...", "targetStepId": "..." }] }.';
      const result = await input.model.generate({
        system: systemPrompt,
        prompt: `${promptInput}${toolResult === undefined ? '' : `\nTool: ${JSON.stringify(toolResult)}`}${routingHint}`,
        modelRequirement: cloudStep?.modelRequirement,
        signal: input.signal,
      });
      const sendTasks = parseSendTasksFromModelOutput(result.text);
      return { output: result.text, sendTasks, usage: result.usage };
    };
  }
}
