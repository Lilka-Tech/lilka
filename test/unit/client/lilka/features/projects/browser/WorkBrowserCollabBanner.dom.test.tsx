import { describe, expect, it, mock } from 'bun:test';
import { act, renderWithProviders, useClientDom } from '../../../../../../harnesses/client-dom.harness';

describe('WorkBrowserCollabBanner', () => {
  useClientDom({ url: 'http://127.0.0.1/' });

  it('renders handoff mode and fires Continue / Cancel callbacks', async () => {
    const onPrimary = mock(() => {});
    const onCancel = mock(() => {});
    const { WorkBrowserCollabBanner } = await import('@/client/lilka/features/projects/views/browser/WorkBrowserCollabBanner');

    const view = await renderWithProviders(
      <WorkBrowserCollabBanner
        collab={{
          collabId: 'c1',
          projectId: 'p1',
          tabId: 't1',
          mode: 'handoff',
          message: 'Complete MFA login and continue',
          status: 'waiting',
          startedAt: new Date().toISOString(),
          timeoutMs: 300_000,
          stepCount: 0,
        }}
        onPrimaryAction={onPrimary}
        onCancel={onCancel}
      />,
    );

    expect(view.container.textContent).toContain('Complete MFA login and continue');
    const primary = view.container.querySelector('[data-browser-collab-action="primary"]') as HTMLButtonElement;
    const cancel = view.container.querySelector('[data-browser-collab-action="cancel"]') as HTMLButtonElement;
    await act(async () => {
      primary.click();
      cancel.click();
    });
    expect(onPrimary).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('renders demonstrate mode with live step count and privacy note', async () => {
    const { WorkBrowserCollabBanner } = await import('@/client/lilka/features/projects/views/browser/WorkBrowserCollabBanner');
    const view = await renderWithProviders(
      <WorkBrowserCollabBanner
        collab={{
          collabId: 'c2',
          projectId: 'p1',
          tabId: 't1',
          mode: 'demonstrate',
          message: 'Demonstrate the checkout flow',
          status: 'waiting',
          startedAt: new Date().toISOString(),
          timeoutMs: 300_000,
          stepCount: 4,
        }}
        onPrimaryAction={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(view.container.querySelector('[data-browser-collab-banner="demonstrate"]')).toBeTruthy();
    expect(view.container.textContent).toContain('4');
  });
});
