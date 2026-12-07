import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const writes: any[] = [];
const inputs: any[] = [];
let queryError = false;
mock.module('@/client/lilka/service', () => ({
  trpc: {
    acpRouter: {
      queryDelegationReceipts: {
        useQuery: (input: any) => {
          inputs.push(input);
          return {
            isSuccess: !queryError,
            error: queryError ? new Error('Read unavailable') : null,
            data: queryError
              ? undefined
              : {
                  items: [
                    {
                      id: 'receipt',
                      createdAt: 'clock',
                      state: 'running',
                      active: false,
                      runId: 'run-marker',
                      targets: ['target-marker'],
                    },
                  ],
                  nextCursor: input.cursor ? null : 'page-two',
                },
            refetch: async () => undefined,
          };
        },
      },
      closeUnknownDelegationReceipt: {
        useMutation: () => ({
          isPending: false,
          error: null,
          reset: () => undefined,
          mutate: (input: any) => writes.push(input),
        }),
      },
    },
  },
}));
mock.module('@/client/lilka/i18n', () => ({ t: (key: string) => key }));
it('requires confirmation, cancels without writes, resets account context and supports previous pages', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { AcpDelegationReceiptsPanel } = await import('@/client/lilka/features/console/views/AgentsView/tabs/AcpDelegationReceiptsPanel');
  const element = document.createElement('div');
  document.body.append(element);
  const root = createRoot(element);
  const render = async (projectId = 'A') => act(async () => root.render(<AcpDelegationReceiptsPanel projectId={projectId} callerId="caller" />));
  const click = async (label: string) => {
    const button = [...element.querySelectorAll('button')].find((b) => b.textContent === label);
    expect(button).toBeTruthy();
    await act(async () => button!.click());
  };
  const dialogOpen = () => element.querySelector<HTMLDialogElement>('[role=dialog]')?.open ?? false;
  try {
    await render();
    expect(element.textContent).toContain('run-marker');
    expect(element.textContent).toContain('target-marker');
    await click('qa.acp.receipts.close');
    expect(dialogOpen()).toBe(true);
    await click('qa.acp.receipts.cancel');
    expect(writes).toHaveLength(0);
    await click('qa.acp.receipts.next');
    expect(inputs.at(-1).cursor).toBe('page-two');
    await click('qa.acp.receipts.previous');
    expect(inputs.at(-1).cursor).toBeUndefined();
    await click('qa.acp.receipts.close');
    await render('B');
    expect(dialogOpen()).toBe(false);
    expect(inputs.at(-1)).toMatchObject({ projectId: 'B', cursor: undefined });
    await click('qa.acp.receipts.close');
    await click('qa.acp.receipts.confirm');
    expect(writes).toEqual([
      {
        projectId: 'B',
        callerId: 'caller',
        id: 'receipt',
        expectedCreatedAt: 'clock',
        confirmation: 'close-unknown-without-reexecution',
      },
    ]);
    queryError = true;
    await render('C');
    expect(element.textContent).toContain('Read unavailable');
    expect(element.textContent).not.toContain('qa.acp.receipts.empty');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.cancelAsync();
  }
});
