import { describe, expect, it } from 'bun:test';
import { EMPTY_TOOL_AFTER_PLAN, resolveProjectToolAfterPlan } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { ToolHookLifecycleService, type ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import { applyRtkToolOutputTransform } from '@/server/lilka/tools/outbound/tools/system/bash/rtk-output-transform';

const result = {
  output: 'raw output',
  exitCode: 0,
  signal: null,
  timedOut: false,
};

async function runThroughLifecycle(plan: { readonly transforms: readonly string[] }) {
  const lifecycle = new ToolHookLifecycleService();
  const lifecycleEvents: ToolLifecycleEvent[] = [];
  const transformTraces: Awaited<ReturnType<typeof applyRtkToolOutputTransform>>['traces'] = [];
  const transformed = await lifecycle.execute({
    toolName: 'run_shell',
    toolCallId: 'call-1',
    authorize: () => undefined,
    execute: () => result,
    transformResult: async (executed) => {
      const applied = await applyRtkToolOutputTransform({
        toolName: 'run_shell',
        result: executed,
        plan,
        transform: (output) => `filtered:${output}`,
      });
      transformTraces.push(...applied.traces);
      return applied.result;
    },
    emit: (event) => lifecycleEvents.push(event),
  });
  return { transformed, lifecycleEvents, transformTraces };
}

describe('RTK tool.after transform', () => {
  it('resolves enabled Project transforms from Hook configuration', async () => {
    const moduleRef = {
      get: () => ({
        listForOwner: async () => [
          {
            enabled: true,
            boundary: 'tool',
            phase: 'after',
            actions: [
              {
                enabled: true,
                kind: 'transform',
                config: { transform: { id: 'rtk' } },
              },
            ],
          },
        ],
      }),
    } as any;
    expect(await resolveProjectToolAfterPlan(moduleRef, 'project-1')).toEqual({
      transforms: ['rtk'],
    });
  });

  it('excludes disabled Hook definitions and Actions', async () => {
    const moduleRef = {
      get: () => ({
        listForOwner: async () => [
          {
            enabled: false,
            boundary: 'tool',
            phase: 'after',
            actions: [
              {
                enabled: true,
                kind: 'transform',
                config: { transform: { id: 'rtk' } },
              },
            ],
          },
          {
            enabled: true,
            boundary: 'tool',
            phase: 'after',
            actions: [
              {
                enabled: false,
                kind: 'transform',
                config: { transform: { id: 'other' } },
              },
            ],
          },
        ],
      }),
    } as any;
    expect(await resolveProjectToolAfterPlan(moduleRef, 'project-1')).toEqual(EMPTY_TOOL_AFTER_PLAN);
  });

  it('returns an empty immutable plan when Hook storage is unavailable', async () => {
    const plan = await resolveProjectToolAfterPlan(
      {
        get: () => {
          throw new Error('unavailable');
        },
      } as any,
      'project-1',
    );
    expect({
      plan,
      frozen: Object.isFrozen(plan),
      transformsFrozen: Object.isFrozen(plan.transforms),
    }).toEqual({
      plan: { transforms: [] },
      frozen: true,
      transformsFrozen: true,
    });
  });

  it('transforms enabled shell output and records a safe completed trace', async () => {
    const transformed = await runThroughLifecycle({ transforms: ['rtk'] });
    expect(transformed).toEqual({
      transformed: { ...result, output: 'filtered:raw output' },
      lifecycleEvents: [
        {
          boundary: 'tool',
          phase: 'before',
          toolCallId: 'call-1',
          toolName: 'run_shell',
          status: 'pending',
          errorCode: null,
        },
        {
          boundary: 'tool',
          phase: 'after',
          toolCallId: 'call-1',
          toolName: 'run_shell',
          status: 'completed',
          errorCode: null,
        },
      ],
      transformTraces: [
        {
          boundary: 'tool',
          phase: 'after',
          transform: 'rtk',
          status: 'completed',
          errorCode: null,
        },
      ],
    });
  });

  it('keeps exact shell output when RTK is disabled', async () => {
    expect(
      await applyRtkToolOutputTransform({
        toolName: 'run_shell',
        result,
        plan: EMPTY_TOOL_AFTER_PLAN,
        transform: () => 'wrong',
      }),
    ).toEqual({
      result,
      traces: [],
    });
  });

  it('keeps exact output and records stable failure when the transform fails', async () => {
    const transformed = await applyRtkToolOutputTransform({
      toolName: 'run_shell',
      result,
      plan: { transforms: ['rtk'] },
      transform: () => {
        throw new Error('private output');
      },
    });
    expect(transformed).toEqual({
      result,
      traces: [
        {
          boundary: 'tool',
          phase: 'after',
          transform: 'rtk',
          status: 'failed',
          errorCode: 'RTK_TRANSFORM_FAILED',
        },
      ],
    });
  });

  it('does not transform non-shell Tool output', async () => {
    expect(
      await applyRtkToolOutputTransform({
        toolName: 'read_file',
        result,
        plan: { transforms: ['rtk'] },
        transform: () => 'wrong',
      }),
    ).toEqual({
      result,
      traces: [],
    });
  });
});
