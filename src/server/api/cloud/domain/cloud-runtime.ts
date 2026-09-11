export interface CloudModelAdapter {
  generate(input: {
    system: string;
    prompt: string;
    modelRequirement?: string;
    signal?: AbortSignal;
  }): Promise<{ text: string; usage?: Record<string, number> }>;
}
export interface CloudToolAdapter {
  call(name: string, input: unknown): Promise<unknown>;
}
export interface CloudRuntimeStep {
  id: string;
  prompt: string;
  agentRef?: string;
  agentSystemPrompt?: string;
  allowedToolRefs?: string[];
  modelRequirement?: string;
  tool?: { name: string; input: unknown };
  qualityGate?: { includes: string };
  maxAttempts?: number;
  numberOfReexecutions?: number;
  allowedNextStepIds?: string[];
  stepKind?: 'normal' | 'quality_gate' | 'final' | 'fail';
}
export interface CloudRuntimeSnapshot {
  kind: 'agent' | 'agency';
  systemPrompt: string;
  entryStepId?: string;
  steps: CloudRuntimeStep[];
}
export type CloudRuntimeEventSink = (type: string, payload: Record<string, unknown>) => Promise<void>;

export class CloudLilkaRuntime {
  constructor(
    private model: CloudModelAdapter,
    private tools: Map<string, CloudToolAdapter>,
  ) {}
  async execute(
    snapshot: CloudRuntimeSnapshot,
    input: unknown,
    signal?: AbortSignal,
    emit: CloudRuntimeEventSink = async () => {},
  ): Promise<{ output: string; trace: Array<Record<string, unknown>> }> {
    const trace: Array<Record<string, unknown>> = [];
    let context = JSON.stringify(input);
    const byId = new Map(snapshot.steps.map((step) => [step.id, step]));
    const entryStepId = snapshot.kind === 'agent' ? snapshot.steps[0]?.id : snapshot.entryStepId;
    if (!entryStepId || !byId.has(entryStepId)) throw new Error('Cloud agency requires a valid entryStepId');
    const pending = [entryStepId];
    const visits = new Map<string, number>();
    while (pending.length > 0) {
      const stepId = pending.shift();
      const step = stepId ? byId.get(stepId) : undefined;
      if (!step) throw new Error(`Cloud graph route references missing step: ${stepId ?? '[empty]'}`);
      const visit = (visits.get(step.id) ?? 0) + 1;
      visits.set(step.id, visit);
      if (visit > 5) throw new Error(`Cloud graph loop protection: step ${step.id} exceeded 5 visits`);
      await emit('step.started', { stepId: step.id });
      if (step.tool && !this.tools.has(step.tool.name)) throw new Error(`runtime capability missing: ${step.tool.name}`);
      let output = '';
      const maxAttempts = Math.max(1, step.maxAttempts ?? 1);
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (signal?.aborted) throw new Error('Cloud runtime execution aborted');
        const tool = step.tool ? this.tools.get(step.tool.name) : undefined;
        const toolResult = step.tool && tool ? await tool.call(step.tool.name, step.tool.input) : undefined;
        const result = await this.model.generate({
          system: snapshot.systemPrompt,
          prompt: `${step.prompt}\nInput: ${context}${toolResult === undefined ? '' : `\nTool: ${JSON.stringify(toolResult)}`}`,
          modelRequirement: step.modelRequirement,
          signal,
        });
        output = result.text;
        trace.push({ stepId: step.id, attempt, usage: result.usage ?? {}, qualityPassed: !step.qualityGate || output.includes(step.qualityGate.includes) });
        await emit('step.attempt.completed', {
          stepId: step.id,
          attempt,
          outputBytes: Buffer.byteLength(output),
          qualityPassed: !step.qualityGate || output.includes(step.qualityGate.includes),
          usage: result.usage ?? {},
        });
        if (!step.qualityGate || output.includes(step.qualityGate.includes)) break;
        if (attempt === maxAttempts) throw new Error(`quality gate failed: ${step.id}`);
      }
      context = output;
      await emit('step.completed', { stepId: step.id });
      for (const targetId of [...(step.allowedNextStepIds ?? [])].sort()) pending.push(targetId);
    }
    return { output: context, trace };
  }
}
