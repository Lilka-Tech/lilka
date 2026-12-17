import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ExplorationControlsSection } from '@/client/lilka/features/console/views/AgentsView/tabs/ExplorationControlsSection';
import type { AgentExplorationConfig } from '@/server/shared/types/decision-exploration';

describe('ExplorationControlsSection', () => {
  it('renders pure System 1 controls and emits updated explorationConfig when strategy is changed', async () => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const host = browser.document.createElement('div');
    browser.document.body.append(host);
    const root = createRoot(host as unknown as HTMLElement);

    const emitted: AgentExplorationConfig[] = [];
    await act(async () =>
      root.render(
        <ExplorationControlsSection
          agentId="agent-s1"
          config={{
            beamWidth: 3,
            maxSteps: 12,
            stopConfidenceThreshold: 0.58,
            enabledDomains: ['filesystem', 'code', 'mcp'],
            selectionStrategy: 'choice',
          }}
          onChange={(next) => emitted.push(next)}
        />,
      ),
    );

    expect(host.querySelector('[data-exploration-controls-section="true"]')).not.toBeNull();
    const strategyButtons = [...host.querySelectorAll('button[aria-pressed]')] as HTMLButtonElement[];
    expect(strategyButtons.length).toBeGreaterThanOrEqual(4);

    // Click 'hybrid' strategy button (index 1)
    await act(async () => strategyButtons[1]!.click());
    expect(emitted.at(-1)?.selectionStrategy).toBe('hybrid');
    expect(emitted.at(-1)?.stopConfidenceThreshold).toBe(0.58);

    await act(async () => root.unmount());
    await browser.happyDOM.close();
  });
});
