import { Injectable } from '@nestjs/common';
import type { CloudModelAdapter, CloudRuntimeSnapshot, CloudToolAdapter } from '@/server/api/cloud/domain/cloud-runtime';
import type { CloudRuntimeStep } from '@/server/api/cloud/domain/cloud-runtime';
import type { CloudHarnessTraversalInput, CloudHarnessTraversalResult } from '../../kernel/cloud-harness-traversal.service';
import { CloudHarnessTraversalService } from '../../kernel/cloud-harness-traversal.service';

export type CloudHarnessRuntimeEventSink = (type: string, payload: Record<string, unknown>) => Promise<void>;
export type CloudHarnessCheckpointSink = (stepId: string, payload: Record<string, unknown>) => Promise<void>;

export type CloudHarnessRuntimeInput = {
  snapshot: CloudRuntimeSnapshot;
  input: unknown;
  model: CloudModelAdapter;
  tools: Map<string, CloudToolAdapter>;
  resolveTools?: (step: CloudRuntimeStep) => Map<string, CloudToolAdapter>;
  signal?: AbortSignal;
  emit?: CloudHarnessRuntimeEventSink;
  checkpoint?: CloudHarnessCheckpointSink;
  taskId?: string;
  cloudRunId?: string;
  projectId?: string;
  agencyId?: string;
  sessionId?: string;
};

export type CloudHarnessRuntimeResult = CloudHarnessTraversalResult;

/**
 * @deprecated Use CloudHarnessTraversalService via CloudHarnessExecutionService. Kept for legacy unit tests only.
 */
export async function traverseHarnessSnapshot(input: CloudHarnessRuntimeInput): Promise<CloudHarnessRuntimeResult> {
  const emit = input.emit ?? (async () => {});
  const checkpoint = input.checkpoint ?? (async () => {});
  const trace: CloudHarnessRuntimeResult['trace'] = [];
  let context = JSON.stringify(input.input);
  const byId = new Map(input.snapshot.steps.map((step) => [step.id, step]));
  const entryStepId = input.snapshot.kind === 'agent' ? input.snapshot.steps[0]?.id : input.snapshot.entryStepId;
  if (!entryStepId || !byId.has(entryStepId)) throw new Error('Harness agency requires a valid entryStepId');
  const pending = [entryStepId];
  const visits = new Map<string, number>();
  while (pending.length > 0) {
    const stepId = pending.shift();
    const step = stepId ? byId.get(stepId) : undefined;
    if (!step) throw new Error(`Harness graph route references missing step: ${stepId ?? '[empty]'}`);
    const visit = (visits.get(step.id) ?? 0) + 1;
    visits.set(step.id, visit);
    if (visit > 5) throw new Error(`Harness graph loop protection: step ${step.id} exceeded 5 visits`);
    await emit('step.started', { stepId: step.id });
    if (step.tool && !input.tools.has(step.tool.name)) throw new Error(`runtime capability missing: ${step.tool.name}`);
    let output = '';
    const stepInput = context;
    const maxAttempts = Math.max(1, step.maxAttempts ?? 1);
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (input.signal?.aborted) throw new Error('Harness runtime execution aborted');
      const tool = step.tool ? input.tools.get(step.tool.name) : undefined;
      const toolResult = step.tool && tool ? await tool.call(step.tool.name, step.tool.input) : undefined;
      const result = await input.model.generate({
        system: input.snapshot.systemPrompt,
        prompt: `${step.prompt}\nInput: ${context}${toolResult === undefined ? '' : `\nTool: ${JSON.stringify(toolResult)}`}`,
        modelRequirement: step.modelRequirement,
        signal: input.signal,
      });
      output = result.text;
      const qualityPassed = !step.qualityGate || output.includes(step.qualityGate.includes);
      trace.push({ stepId: step.id, attempt, usage: result.usage ?? {}, qualityPassed, status: 'completed' });
      await emit('step.attempt.completed', {
        stepId: step.id,
        attempt,
        outputBytes: Buffer.byteLength(output),
        qualityPassed,
        usage: result.usage ?? {},
      });
      if (qualityPassed) break;
      if (attempt === maxAttempts) throw new Error(`quality gate failed: ${step.id}`);
    }
    context = output;
    await emit('step.completed', { stepId: step.id, output });
    await checkpoint(step.id, { input: stepInput, output, attempt: trace.at(-1)?.attempt ?? 1, status: 'completed' });
    for (const targetId of [...(step.allowedNextStepIds ?? [])].sort()) pending.push(targetId);
  }
  return { output: context, trace, bypasses: [] };
}

@Injectable()
export class CloudHarnessRuntimeService {
  constructor(private readonly traversal: CloudHarnessTraversalService) {}

  execute(input: CloudHarnessRuntimeInput): Promise<CloudHarnessRuntimeResult> {
    if (!input.taskId || !input.cloudRunId || !input.projectId || !input.agencyId || !input.sessionId) {
      throw new Error('Cloud harness runtime requires taskId, cloudRunId, projectId, agencyId, and sessionId');
    }
    return this.traversal.execute(input as CloudHarnessTraversalInput);
  }
}
