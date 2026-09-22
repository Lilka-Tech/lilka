import type { ResolvedToolAfterPlan } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { includesToolAfterTransform } from '@/server/lilka/hooks/application/runtime/tool-after-plan';

export interface ToolOutputEnvelope {
  output: string;
  exitCode: number;
  signal: string | null;
  timedOut: boolean;
}

export interface ToolOutputTransformTrace {
  boundary: 'tool';
  phase: 'after';
  transform: 'rtk';
  status: 'completed' | 'failed';
  errorCode: string | null;
}

export async function applyRtkToolOutputTransform(input: {
  toolName: string;
  result: ToolOutputEnvelope;
  plan?: ResolvedToolAfterPlan;
  transform: (output: string) => string | Promise<string>;
}): Promise<{ result: ToolOutputEnvelope; traces: ToolOutputTransformTrace[] }> {
  if (input.toolName !== 'run_shell' || !includesToolAfterTransform(input.plan, 'rtk')) return { result: input.result, traces: [] };
  try {
    const output = await input.transform(input.result.output);
    return {
      result: { ...input.result, output },
      traces: [{ boundary: 'tool', phase: 'after', transform: 'rtk', status: 'completed', errorCode: null }],
    };
  } catch {
    return {
      result: input.result,
      traces: [{ boundary: 'tool', phase: 'after', transform: 'rtk', status: 'failed', errorCode: 'RTK_TRANSFORM_FAILED' }],
    };
  }
}
