import { expect, test } from 'bun:test';
import {
  buildOverridesFromBlocks,
  controllerPromptsFromBlock,
  runtimeBlockSaveBlockedReason,
} from '@/client/lilka/features/projects/harness/sections/agent-runtime-block-state';

const projectController = { controllerMode: 'generative', executorKind: 'model', modelId: '11111111-1111-4111-8111-111111111111' };
const projectTools = { executorKind: 'model', modelId: '11111111-1111-4111-8111-111111111111' };

test('inherit controller omits agent-controller override', () => {
  const overrides = buildOverridesFromBlocks(
    {
      controller: { mode: 'inherit', controllerMode: 'generative', executorKind: 'model', modelId: '', decisionModelId: '', closedEscalationMode: 'none' },
      tools: { mode: 'inherit', executorKind: 'model', modelId: '', decisionModelId: '', deniedToolNames: '' },
    },
    projectController,
    projectTools,
  );
  expect(overrides['agent-controller']).toBeUndefined();
});

test('explicit closed loop persists delta', () => {
  const overrides = buildOverridesFromBlocks(
    {
      controller: {
        mode: 'explicit',
        controllerMode: 'closed',
        executorKind: 'decision',
        modelId: '',
        decisionModelId: '@jev',
        closedEscalationMode: 'generation',
      },
      tools: { mode: 'inherit', executorKind: 'model', modelId: '', decisionModelId: '', deniedToolNames: '' },
    },
    projectController,
    projectTools,
  );
  expect(overrides['agent-controller']?.prompts?.controllerMode).toBe('closed');
  expect(overrides['agent-controller']?.prompts?.decisionModelId).toBe('@jev');
});

test('inherit tools with extra deny only persists deniedToolNames', () => {
  const overrides = buildOverridesFromBlocks(
    {
      controller: { mode: 'inherit', controllerMode: 'generative', executorKind: 'model', modelId: '', decisionModelId: '', closedEscalationMode: 'none' },
      tools: { mode: 'inherit', executorKind: 'model', modelId: '', decisionModelId: '', deniedToolNames: 'run_shell' },
    },
    projectController,
    projectTools,
  );
  expect(overrides['tool-routing']?.prompts).toEqual({ deniedToolNames: 'run_shell' });
});

test('explicit tools decision @jev persists delta against project model routing', () => {
  const overrides = buildOverridesFromBlocks(
    {
      controller: { mode: 'inherit', controllerMode: 'generative', executorKind: 'model', modelId: '', decisionModelId: '', closedEscalationMode: 'none' },
      tools: { mode: 'explicit', executorKind: 'decision', modelId: '', decisionModelId: '@jev', deniedToolNames: '' },
    },
    projectController,
    projectTools,
  );
  expect(overrides['tool-routing']?.prompts?.executorKind).toBe('decision');
  expect(overrides['tool-routing']?.prompts?.decisionModelId).toBe('@jev');
});

test('closed loop without decision model blocks save', () => {
  expect(
    runtimeBlockSaveBlockedReason({
      controller: {
        mode: 'explicit',
        controllerMode: 'closed',
        executorKind: 'decision',
        modelId: '',
        decisionModelId: '',
        closedEscalationMode: 'none',
      },
      tools: { mode: 'inherit', executorKind: 'model', modelId: '', decisionModelId: '', deniedToolNames: '' },
    }),
  ).toBe('closed-needs-model');
});

test('controllerPromptsFromBlock closed includes decision model', () => {
  expect(
    controllerPromptsFromBlock({
      mode: 'explicit',
      controllerMode: 'closed',
      executorKind: 'decision',
      modelId: '',
      decisionModelId: '22222222-2222-4222-8222-222222222222',
      closedEscalationMode: 'none',
    }).decisionModelId,
  ).toBe('22222222-2222-4222-8222-222222222222');
});
