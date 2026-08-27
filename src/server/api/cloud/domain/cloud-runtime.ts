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
  modelRequirement?: string;
  tool?: { name: string; input: unknown };
  qualityGate?: { includes: string };
  maxAttempts?: number;
}
export interface CloudRuntimeSnapshot {
  kind: 'agent' | 'agency';
  systemPrompt: string;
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
    for (const step of snapshot.steps) {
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
    }
    return { output: context, trace };
  }
}
