import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const discover = mock();
mock.module('@/client/lilka/service', () => ({
  trpc: {
    acpRouter: {
      discoverOptions: {
        useMutation: () => ({
          mutate: discover,
          isPending: false,
          data: {
            ok: true,
            configOptions: [
              {
                id: 'model',
                name: 'Modelo ACP',
                type: 'select',
                currentValue: 'fast',
                options: [
                  { value: 'fast', name: 'Fast' },
                  { value: 'deep', name: 'Deep' },
                ],
              },
            ],
            modes: {
              currentModeId: 'default',
              availableModes: [
                { id: 'default', name: 'Default' },
                { id: 'plan', name: 'Plan' },
              ],
            },
          },
        }),
      },
    },
  },
}));
it('edits native model and mode in the agent editor and discovers only on explicit action', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { AcpNativeOptions } = require('@/client/lilka/features/console/views/AgentsView/tabs/AcpNativeOptions');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const change = mock();
  try {
    await act(async () =>
      root.render(
        <AcpNativeOptions provider={{ id: 'qa', name: 'QA ACP', command: 'node', args: ['fixture.mjs'] }} saved={{ custom: true }} onChange={change} />,
      ),
    );
    expect(discover).not.toHaveBeenCalled();
    await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
    expect(discover).toHaveBeenCalledWith({ acpCommand: 'node', acpArgs: '["fixture.mjs"]', acpEnv: '{}' });
    const selects = container.querySelectorAll('select');
    expect(selects).toHaveLength(2);
    await act(async () => {
      selects[0].value = 'deep';
      selects[0].dispatchEvent(new browser.Event('change', { bubbles: true }) as unknown as Event);
    });
    await act(async () => {
      selects[1].value = 'plan';
      selects[1].dispatchEvent(new browser.Event('change', { bubbles: true }) as unknown as Event);
    });
    expect(change).toHaveBeenLastCalledWith({ custom: true, model: 'deep', mode: 'plan' });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});
