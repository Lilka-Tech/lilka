import { describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { StationSavePatch } from '@/client/lilka/features/console/views/AgenciesView/LineStationsEditor';
import {
  buildReorderStationsPlan,
  computeStationLoopEdges,
  orderLineStations,
  resolveAgentModelName,
} from '@/client/lilka/features/console/views/AgenciesView/lineStationsModel';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

function makeAgent(overrides: Partial<AgentResponse> & { id: string; name: string }): AgentResponse {
  return {
    description: '',
    systemPrompt: '',
    type: 'specialized',
    modelId: 'model-1',
    model: {
      id: 'model-1',
      name: 'llm-inner/Qwen4-35B-A3B',
      providerId: 'provider-1',
      modelKey: 'llm-inner/Qwen4-35B-A3B',
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as AgentResponse['model'],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  } as AgentResponse;
}

function makeStep(overrides: Partial<StepResponse> & { id: string; name: string }): StepResponse {
  return {
    agencyId: 'line-1',
    description: '',
    stepKind: 'normal',
    agentId: null,
    subAgencyId: null,
    parentId: null,
    returnStepId: null,
    allowedNextStepIds: [],
    maxRetries: 3,
    numberOfReexecutions: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  } as StepResponse;
}

const sampleAgents: AgentResponse[] = [
  makeAgent({ id: 'agent-planner', name: 'EnginePlanner', description: 'Plans one edit.' }),
  makeAgent({ id: 'agent-impl', name: 'EngineImplementer', description: 'Implements the edit.' }),
  makeAgent({ id: 'agent-review', name: 'EngineReviewer', description: 'Checks correctness.' }),
  makeAgent({ id: 'agent-eval', name: 'EngineEvaluator', description: 'Benchmarks and proposes ideas.' }),
];

// Intentionally scrambled DB order (Avaliador first, Planejador second)
const scrambledSteps: StepResponse[] = [
  makeStep({
    id: 'step-eval',
    name: 'Avaliador',
    description: 'Benchmark and propose next ideas.',
    agentId: 'agent-eval',
    allowedNextStepIds: ['step-impl', 'step-plan', 'step-fail'],
    maxRetries: 10,
  }),
  makeStep({
    id: 'step-plan',
    name: 'Planejador',
    description: 'Select an idea and specify one edit.',
    agentId: 'agent-planner',
    allowedNextStepIds: ['step-impl', 'step-fail'],
    maxRetries: 3,
  }),
  makeStep({
    id: 'step-final',
    name: 'Completed',
    stepKind: 'final',
    maxRetries: 1,
  }),
  makeStep({
    id: 'step-review',
    name: 'Reviewer',
    description: 'Verify tests, build, and quality.',
    stepKind: 'quality_gate',
    agentId: 'agent-review',
    returnStepId: 'step-impl',
    allowedNextStepIds: ['step-eval', 'step-impl'],
    maxRetries: 5,
  }),
  makeStep({
    id: 'step-fail',
    name: 'Failed',
    stepKind: 'fail',
    maxRetries: 1,
  }),
  makeStep({
    id: 'step-impl',
    name: 'Implementador',
    description: 'Apply one minimal template edit.',
    agentId: 'agent-impl',
    allowedNextStepIds: ['step-review', 'step-fail'],
    maxRetries: 4,
  }),
];

describe('lineStationsModel', () => {
  it('resolves model names safely without coercing objects to [object Object]', () => {
    expect(resolveAgentModelName(sampleAgents[0])).toBe('llm-inner/Qwen4-35B-A3B');
    expect(resolveAgentModelName({ model: 'custom-model' as unknown as AgentResponse['model'] })).toBe('custom-model');
    expect(resolveAgentModelName({ model: null })).toBeNull();
    expect(resolveAgentModelName(undefined)).toBeNull();
    expect(resolveAgentModelName({ model: { id: 'x' } as unknown as AgentResponse['model'] })).toBeNull();
  });

  it('orders stations topologically from entryStepId and keeps terminals last', () => {
    const ordered = orderLineStations(scrambledSteps, 'step-plan');
    expect(ordered.map((step) => step.name)).toEqual(['Planejador', 'Implementador', 'Reviewer', 'Avaliador', 'Completed', 'Failed']);
  });

  it('extracts gate return and loop-back edges for the production-line rail', () => {
    const workSteps = orderLineStations(scrambledSteps, 'step-plan').filter((step) => step.stepKind !== 'final' && step.stepKind !== 'fail');
    const loops = computeStationLoopEdges(workSteps);
    expect(loops).toEqual([
      {
        fromId: 'step-review',
        fromIndex: 2,
        fromName: 'Reviewer',
        toId: 'step-impl',
        toIndex: 1,
        toName: 'Implementador',
        kind: 'gate_return',
      },
      {
        fromId: 'step-eval',
        fromIndex: 3,
        fromName: 'Avaliador',
        toId: 'step-impl',
        toIndex: 1,
        toName: 'Implementador',
        kind: 'loop_return',
      },
      {
        fromId: 'step-eval',
        fromIndex: 3,
        fromName: 'Avaliador',
        toId: 'step-plan',
        toIndex: 0,
        toName: 'Planejador',
        kind: 'loop_return',
      },
    ]);
  });

  it('computes graph-based reorder plans that swap neighbors and update entryStepId when slot 01 changes', () => {
    const workSteps = orderLineStations(scrambledSteps, 'step-plan').filter((step) => step.stepKind !== 'final' && step.stepKind !== 'fail');
    const plan = buildReorderStationsPlan(workSteps, 'step-impl', 'up', 'step-plan');
    expect(plan).not.toBeNull();
    expect(plan?.nextEntryStepId).toBe('step-impl');

    const updateMap = new Map(plan?.stepUpdates.map((item) => [item.id, item.allowedNextStepIds]));
    const updatedSteps = scrambledSteps.map((step) => (updateMap.has(step.id) ? { ...step, allowedNextStepIds: updateMap.get(step.id) ?? [] } : step));
    const reordered = orderLineStations(updatedSteps, plan?.nextEntryStepId ?? 'step-plan');
    expect(reordered.map((step) => step.name)).toEqual(['Implementador', 'Planejador', 'Reviewer', 'Avaliador', 'Completed', 'Failed']);
  });
});

describe('LineStationsEditor DOM', () => {
  it('renders minimalist rail (01-06), compact list, grouped targets, sticky Save/Cancel, and fires callbacks', async () => {
    const window = new Window();
    Object.assign(globalThis, {
      window,
      document: window.document,
      navigator: window.navigator,
      HTMLElement: window.HTMLElement,
      HTMLButtonElement: window.HTMLButtonElement,
      HTMLInputElement: window.HTMLInputElement,
      HTMLSelectElement: window.HTMLSelectElement,
      HTMLTextAreaElement: window.HTMLTextAreaElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });

    const { createRoot } = await import('react-dom/client');
    const { LineStationsEditor } = await import('@/client/lilka/features/console/views/AgenciesView/LineStationsEditor');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    const calls = {
      selected: [] as string[],
      entry: [] as string[],
      saved: [] as Array<{ id: string; patch: StationSavePatch }>,
      reordered: [] as Array<[string, 'up' | 'down']>,
    };

    let activeStepId: string | null = null;
    const render = async () => {
      await act(async () => {
        root.render(
          <LineStationsEditor
            steps={scrambledSteps}
            agents={sampleAgents}
            agencies={[]}
            activeStepId={activeStepId}
            entryStepId="step-plan"
            continuousLoop={true}
            hideHeaderToolbar={true}
            invalidAggregatorStepIds={new Set()}
            onToggleContinuousLoop={() => {}}
            onStepClick={(id) => {
              activeStepId = id;
              calls.selected.push(id);
            }}
            onAddStep={() => {}}
            onSaveStep={(id, patch) => calls.saved.push({ id, patch })}
            onUpdateStep={() => {}}
            onDeleteStep={() => {}}
            onSetEntryStep={(id) => calls.entry.push(id)}
            onReorderStep={(id, dir) => calls.reordered.push([id, dir])}
            onConnect={() => {}}
            onDisconnect={() => {}}
          />,
        );
      });
    };

    try {
      await render();

      // Zero [object Object] anywhere, clean model name visible, and hidden duplicate toolbar
      expect(container.textContent).not.toContain('[object Object]');
      expect(container.textContent).toContain('llm-inner/Qwen4-35B-A3B');
      expect(container.textContent).not.toContain('Add Station');

      // Minimalist horizontal rail includes 01..04 and terminals 05 Completed / 06 Failed + discreet returns
      const rail = container.querySelector('nav');
      expect(rail).not.toBeNull();
      expect(rail?.textContent).toContain('01Planejador');
      expect(rail?.textContent).toContain('05Completed');
      expect(rail?.textContent).toContain('06Failed');
      expect(rail?.textContent).toContain('03 Reviewer → 02 Implementador');

      // Collapsed rows: only one <textarea> exists (inside the side inspector)
      expect(container.querySelectorAll('textarea')).toHaveLength(1);
      const inspector = container.querySelector('aside');
      expect(inspector).not.toBeNull();
      expect((inspector?.querySelector('input[type="text"]') as HTMLInputElement | null)?.value).toBe('Planejador');

      // Targets grouped by Forward / Failure (and Return when selecting Reviewer)
      expect(inspector?.textContent).toContain('Forward');
      expect(inspector?.textContent).toContain('Failure');
      const targetButtons = [...(inspector?.querySelectorAll('button[aria-pressed]') ?? [])];
      expect(targetButtons.some((btn) => btn.textContent?.includes('Completed'))).toBe(false);

      // Save changes and Cancel are initially disabled when clean
      const getSaveBtn = () =>
        [...(container.querySelectorAll('aside button') ?? [])].find((btn) => btn.textContent?.includes('Save changes')) as HTMLButtonElement | undefined;
      const getCancelBtn = () =>
        [...(container.querySelectorAll('aside button') ?? [])].find((btn) => btn.textContent?.includes('Cancel')) as HTMLButtonElement | undefined;
      expect(getSaveBtn()?.disabled).toBe(true);
      expect(getCancelBtn()?.disabled).toBe(true);

      // Toggle a target chip marks draft dirty, Cancel reverts cleanly
      const reviewerChip = targetButtons.find((btn) => btn.textContent?.includes('Reviewer')) as HTMLButtonElement | undefined;
      expect(reviewerChip).toBeDefined();
      await act(async () => {
        reviewerChip?.click();
      });
      expect(getSaveBtn()?.disabled).toBe(false);
      expect(container.textContent).toContain('Unsaved changes');

      await act(async () => {
        getCancelBtn()?.click();
      });
      expect(getSaveBtn()?.disabled).toBe(true);
      expect(calls.saved).toHaveLength(0);

      // Toggle target again and click Save changes -> emits atomic save patch
      await act(async () => {
        reviewerChip?.click();
      });
      await act(async () => {
        getSaveBtn()?.click();
      });
      expect(calls.saved).toHaveLength(1);
      expect(calls.saved[0]?.id).toBe('step-plan');
      expect(calls.saved[0]?.patch.allowedNextStepIds).toContain('step-review');

      // Clicking Reviewer in the rail switches inspector, exposes Return group & Set entry
      const railReviewerBtn = [...(rail?.querySelectorAll('button') ?? [])].find((btn) => btn.textContent?.includes('03Reviewer')) as
        | HTMLButtonElement
        | undefined;
      expect(railReviewerBtn).toBeDefined();
      await act(async () => {
        railReviewerBtn?.click();
      });
      await render();
      expect(calls.selected).toContain('step-review');
      expect(container.querySelector('aside')?.textContent).toContain('Return');

      const setEntryBtn = [...(container.querySelectorAll('aside button') ?? [])].find((btn) => btn.textContent?.includes('Set entry')) as
        | HTMLButtonElement
        | undefined;
      expect(setEntryBtn).toBeDefined();
      await act(async () => {
        setEntryBtn?.click();
      });
      expect(calls.entry).toEqual(['step-review']);

      // Reorder up button on Implementador triggers onReorderStep
      const moveUpImpl = [...container.querySelectorAll('button')].find(
        (btn) => btn.getAttribute('aria-label')?.includes('Implementador') && btn.textContent === '↑',
      ) as HTMLButtonElement | undefined;
      expect(moveUpImpl).toBeDefined();
      await act(async () => {
        moveUpImpl?.click();
      });
      expect(calls.reordered).toEqual([['step-impl', 'up']]);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.happyDOM.abort();
    }
  });

  it('renders clean model names with zero [object Object] in AgencyParticipantsSection', async () => {
    const window = new Window();
    Object.assign(globalThis, {
      window,
      document: window.document,
      navigator: window.navigator,
      HTMLElement: window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });

    mock.module('@/client/lilka/service', () => ({
      trpc: {
        agentRouter: {
          queryAgents: {
            useQuery: () => ({ data: sampleAgents, isLoading: false, isError: false }),
          },
        },
      },
    }));

    const { createRoot } = await import('react-dom/client');
    const { AgencyParticipantsSection } = await import('@/client/lilka/features/workshop/editors/agencies/AgencyParticipantsSection');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <MemoryRouter>
            <AgencyParticipantsSection
              agency={
                {
                  id: 'line-1',
                  name: 'engine-autotune',
                  steps: scrambledSteps,
                } as never
              }
            />
          </MemoryRouter>,
        );
      });
      expect(container.textContent).toContain('EnginePlanner');
      expect(container.textContent).toContain('llm-inner/Qwen4-35B-A3B');
      expect(container.textContent).not.toContain('[object Object]');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.happyDOM.abort();
    }
  });
});
