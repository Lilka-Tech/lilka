export interface CloudModelAdapter {
  generate(input: { system: string; prompt: string; modelRequirement?: string }): Promise<{ text: string; usage?: Record<string, number> }>;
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

export class CloudLilkaRuntime {
  constructor(
    private model: CloudModelAdapter,
    private tools: Map<string, CloudToolAdapter>,
  ) {}
  async execute(snapshot: CloudRuntimeSnapshot, input: unknown): Promise<{ output: string; trace: Array<Record<string, unknown>> }> {
    const trace: Array<Record<string, unknown>> = [];
    let context = JSON.stringify(input);
    for (const step of snapshot.steps) {
      if (step.tool && !this.tools.has(step.tool.name)) throw new Error(`runtime capability missing: ${step.tool.name}`);
      let output = '';
      const maxAttempts = Math.max(1, step.maxAttempts ?? 1);
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const tool = step.tool ? this.tools.get(step.tool.name) : undefined;
        const toolResult = step.tool && tool ? await tool.call(step.tool.name, step.tool.input) : undefined;
        const result = await this.model.generate({
          system: snapshot.systemPrompt,
          prompt: `${step.prompt}\nInput: ${context}${toolResult === undefined ? '' : `\nTool: ${JSON.stringify(toolResult)}`}`,
          modelRequirement: step.modelRequirement,
        });
        output = result.text;
        trace.push({ stepId: step.id, attempt, usage: result.usage ?? {}, qualityPassed: !step.qualityGate || output.includes(step.qualityGate.includes) });
        if (!step.qualityGate || output.includes(step.qualityGate.includes)) break;
        if (attempt === maxAttempts) throw new Error(`quality gate failed: ${step.id}`);
      }
      context = output;
    }
    return { output: context, trace };
  }
}
