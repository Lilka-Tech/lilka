import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const catalog = [
  { id: 'tools', displayName: 'Tools', description: 'Domain tool discovery and execution', kind: 'native' as const, defaultEnabled: true },
  { id: 'mcp', displayName: 'MCP', description: 'Remote MCP server tools', kind: 'native' as const, defaultEnabled: true },
  { id: 'skills', displayName: 'Skills', description: 'Attached skill scripts and resources', kind: 'native' as const, defaultEnabled: true },
  { id: 'filesystem', displayName: 'Filesystem', description: 'Workspace file and directory operations', kind: 'native' as const, defaultEnabled: true },
];

mock.module('@/client/lilka/service', () => ({
  trpc: { messageRouter: { queryActionSurfacePlugins: { useQuery: () => ({ data: catalog }) } } },
}));

import { ActionSurfaceDetails } from '@/client/lilka/components/molecules/ActionSurfaceDetails';
import { ActionSurfaceSettings } from '@/client/lilka/features/workshop/editors/agents/ActionSurfaceSettings';
import { parseActionSurfaceActivity } from '@/client/lilka/utils/action-surface-activity';
import { createStreamUiState, reduceStreamEventState } from '@/client/lilka/utils/stream-event-state';
import type { ActionSurfaceConfig } from '@/server/shared/types/action-surface';

it('configures bounded providers and saves the typed configuration while explaining System 1', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let saved: ActionSurfaceConfig | undefined;
  await act(async () =>
    root.render(
      <ActionSurfaceSettings
        systemOne
        busy={false}
        onSave={async (value) => {
          saved = value;
        }}
      />,
    ),
  );
  expect(container.textContent).toContain('Discovery is required');
  expect(container.textContent).toContain('requiring generated fields are unavailable');
  expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(4);
  await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
  expect(saved?.maxActions).toBe(24);
  expect(saved?.enabledProviders).toContain('filesystem');
  await act(async () => root.render(<ActionSurfaceSettings systemOne delegatedGeneration busy={false} onSave={async () => {}} />));
  expect(container.textContent).toContain('delegated to the configured System 2');
  expect(container.textContent).toContain('Observation → Discovery');
  expect(container.textContent).not.toContain('requiring generated fields are unavailable');
  await act(async () => root.unmount());
  browser.happyDOM.abort();
});

it('renders trace phases separately from response text, deduplicates and rejects invalid events', async () => {
  const event = {
    type: 'action-surface',
    eventId: 'choice-1',
    payload: {
      phase: 'choice',
      at: new Date().toISOString(),
      providerId: 'filesystem',
      actionId: 'read:README.md',
      detail: { apiKey: 'secret-material', choice: 'read:README.md' },
    },
  };
  const state = createStreamUiState();
  reduceStreamEventState(state, event);
  reduceStreamEventState(state, event);
  reduceStreamEventState(state, { type: 'text-delta', text: 'Read complete' });
  expect(state.text).toBe('Read complete');
  expect(state.parts.filter((part) => part.type === 'activity')).toHaveLength(1);
  expect(parseActionSurfaceActivity({ ...event, payload: { phase: 'score' } })).toBeNull();
  const activity = parseActionSurfaceActivity(event)!;
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<ActionSurfaceDetails activity={activity} />));
  expect(container.textContent).toContain('Action Surface · choice');
  expect(container.textContent).not.toContain('secret-material');
  expect(container.querySelector('details')?.open).toBe(false);
  await act(async () => root.unmount());
  browser.happyDOM.abort();
});
