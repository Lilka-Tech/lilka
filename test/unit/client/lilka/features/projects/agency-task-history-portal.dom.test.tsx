import { afterEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ taskRouter: { queryTasksByAgency: { invalidate: async () => undefined } } }),
    taskRouter: {
      deleteTask: { useMutation: () => ({ isPending: false }) },
      updateTask: { useMutation: () => ({ isPending: false }) },
    },
  },
}));
mock.module('@/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel', () => ({
  AgencyConversationExecutionPanel: () => <div>Loaded task details</div>,
}));
mock.module('@/client/lilka/components/molecules/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
const { AgencyTaskHistoryModal } = await import('@/client/lilka/features/projects/components/AgencyTaskHistoryModal/AgencyTaskHistoryModal');
let cleanup = () => {};
afterEach(() => cleanup());

it('renders viewport task details outside the filtered sidebar and restores close behavior', async () => {
  const browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, HTMLElement: browser.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement('aside');
  container.style.backdropFilter = 'blur(16px)';
  document.body.appendChild(container);
  const root = createRoot(container);
  const close = mock(() => {});
  cleanup = () => {
    act(() => root.unmount());
    browser.close();
  };
  await act(async () => root.render(<AgencyTaskHistoryModal isOpen agencyId="agency-one" taskId="task-one" taskLabel="Selected task" onClose={close} />));
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog?.textContent).toContain('Loaded task details');
  expect(container.contains(dialog)).toBe(false);
  expect(dialog?.parentElement?.parentElement).toBe(document.body);
  await act(async () => document.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Escape' })));
  expect(close).toHaveBeenCalledTimes(1);
});

it('keeps inline task details inside the side panel', async () => {
  const browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, HTMLElement: browser.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement('aside');
  container.style.position = 'relative';
  document.body.appendChild(container);
  const root = createRoot(container);
  cleanup = () => {
    act(() => root.unmount());
    browser.close();
  };
  await act(async () =>
    root.render(<AgencyTaskHistoryModal isOpen inline agencyId="agency-one" taskId="task-one" taskLabel="Selected task" onClose={() => {}} />),
  );
  const dialog = document.querySelector('[role="dialog"]');
  expect(container.contains(dialog)).toBe(true);
  expect(dialog?.parentElement?.style.position).toBe('absolute');
  expect(dialog?.textContent).toContain('Loaded task details');
});
