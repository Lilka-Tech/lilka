import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { AgencyDagView } from '@/client/lilka/features/console/views/AgenciesView/DagView/AgencyDagView';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

it('reframes the graph when the right panel shrinks and restores the available canvas', async () => {
  const browser = new Window();
  let width = 1100;
  let resized: () => void = () => {};
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect() {}
    },
  });
  Object.defineProperty(browser.HTMLElement.prototype, 'clientWidth', { get: () => width, configurable: true });
  Object.defineProperty(browser.HTMLElement.prototype, 'clientHeight', { get: () => 800, configurable: true });
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const steps = Array.from({ length: 5 }, (_, index) => ({
    id: `s${index}`,
    name: `Step ${index}`,
    order: index,
    agencyId: 'a1',
    allowedNextStepIds: index < 4 ? [`s${index + 1}`] : [],
  })) as StepResponse[];
  try {
    await act(async () => root.render(<AgencyDagView steps={steps} agents={[]} agencies={[]} mode="monitor" />));
    const transform = () => (container.querySelector('[role="application"] > div') as HTMLElement).style.transform;
    const fullWidthTransform = transform();
    width = 500;
    await act(async () => resized());
    expect(transform()).not.toBe(fullWidthTransform);
    const narrowed = transform();
    width = 1100;
    await act(async () => resized());
    expect(transform()).not.toBe(narrowed);
    expect(transform()).toBe(fullWidthTransform);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
