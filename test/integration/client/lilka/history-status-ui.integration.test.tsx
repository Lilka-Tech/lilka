import { describe, expect, it } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { HistoryCaptureCapabilitiesPanel } from '@/client/lilka/features/memories/components/HistoryCaptureCapabilitiesPanel';
import { HistoryCaptureDeliveryStatus } from '@/client/lilka/features/memories/components/HistoryCaptureDeliveryStatus';
import { HistoryStorageCapacityStatus } from '@/client/lilka/features/memories/components/HistoryStorageCapacityStatus';
import { historyPersonalCacheHash } from '@/client/lilka/features/memories/historyPersonalCache';
import { HISTORY_MAC_BROWSER_APP_IDS, historyCaptureCapabilities } from '@/server/shared/schemas/history-capture-capabilities';
import { renderWithProviders, useClientDom } from '../../../harnesses/client-dom.harness';

describe('History status UI and personal cache isolation', () => {
  useClientDom();

  it('distinguishes platform capture adapters from permissions and renders capability notes', async () => {
    const linux = historyCaptureCapabilities('linux');
    expect(linux.accessibilityAdapter).toBe('not-implemented');
    expect(linux.linuxSession).toBe('unknown');
    expect(historyCaptureCapabilities('linux', 'wayland').linuxSession).toBe('wayland');
    expect(historyCaptureCapabilities('linux', 'x11').linuxSession).toBe('x11');
    expect(linux.waylandPortalSession).toBe('not-implemented');
    expect(linux.screenshotAdapter).toBe('electron');
    expect(linux.browserOriginApps).toEqual([]);
    expect(linux.documentPathAdapter).toBe('not-implemented');
    expect(historyCaptureCapabilities('linux', 'x11').accessibilityAdapter).toBe('linux-atspi');
    expect(historyCaptureCapabilities('linux', 'x11').activeWindowIdentity).toBe('linux-x11');
    expect(historyCaptureCapabilities('linux', 'wayland').accessibilityAdapter).toBe('not-implemented');
    expect(historyCaptureCapabilities('linux', 'wayland').activeWindowIdentity).toBe('not-implemented');

    const windows = historyCaptureCapabilities('win32');
    expect(windows.accessibilityAdapter).toBe('windows-uia');
    expect(windows.activeWindowIdentity).toBe('windows-native');
    expect(windows.documentPathAdapter).toBe('not-implemented');

    const mac = historyCaptureCapabilities('darwin');
    expect(mac.browserOriginApps).toEqual([...HISTORY_MAC_BROWSER_APP_IDS]);
    expect(mac.documentPathAdapter).toBe('mac-ax-document');
    expect(historyCaptureCapabilities('unknown').screenshotAdapter).toBe('not-implemented');

    const linuxView = await renderWithProviders(<HistoryCaptureCapabilitiesPanel capabilities={linux} />);
    const linuxText = linuxView.container.textContent ?? '';
    expect(linuxText).toContain('it does not confirm permissions or successful capture');
    expect(linuxText).toContain('images are not equivalent to text capture');
    expect(linuxText).toContain('document path reading is not implemented on this platform');
    expect(linuxText).toContain('AppImage relies on system installation');
    expect(linuxText).toContain('the Electron adapter does not prove Wayland support');
    expect(linuxText).toContain('This list does not verify component availability');

    await linuxView.rerender(<HistoryCaptureCapabilitiesPanel capabilities={mac} />);
    expect(linuxView.container.textContent ?? '').toContain('requires an application-provided document path');

    await linuxView.rerender(<HistoryCaptureCapabilitiesPanel />);
    expect(linuxView.container.innerHTML).toBe('');
  });

  it('reports diagnostic delivery failure without claiming capture stopped or evidence was delivered', async () => {
    const view = await renderWithProviders(<HistoryCaptureDeliveryStatus failed={false} />);
    expect(view.container.innerHTML).toBe('');

    await view.rerender(<HistoryCaptureDeliveryStatus failed />);
    expect(view.container.querySelector('[role="status"]')).not.toBeNull();
    const text = view.container.textContent ?? '';
    expect(text).toContain('Saved diagnostics will be resent when possible');
    expect(text).toContain('does not confirm capture interruption or evidence delivery');
  });

  it('shows observed quota excess only for measured usage above the limit', async () => {
    const view = await renderWithProviders(<HistoryStorageCapacityStatus bytes={undefined} maxBytes={100} />);
    for (const bytes of [undefined, 0, 99, 100]) {
      await view.rerender(<HistoryStorageCapacityStatus bytes={bytes} maxBytes={100} />);
      expect(view.container.innerHTML).toBe('');
    }

    await view.rerender(<HistoryStorageCapacityStatus bytes={105} maxBytes={100} />);
    expect(view.container.querySelector('[role="status"]')).not.toBeNull();
    const text = view.container.textContent ?? '';
    expect(text).toContain('exceeds the limit by 5 bytes');
    expect(text).toContain('delivery remains pending');
    expect(text).toContain('does not delete derived memories');
    expect(text).toContain('Unindexed files and local queues');
  });

  for (const route of ['storageUsage', 'overview', 'readSource', 'executionJournal', 'deletion-list']) {
    it(`partitions ${route} and its late response by account`, async () => {
      const client = new QueryClient();
      const key = [
        [route === 'deletion-list' ? 'historyDeletionRouter' : 'historyRouter', route === 'deletion-list' ? 'list' : route],
        { input: {}, type: 'query' },
      ];
      const a = historyPersonalCacheHash({ sub: 'a', email: 'same@example.test' });
      const b = historyPersonalCacheHash({ sub: 'b', email: 'same@example.test' });
      let finish!: (value: number) => void;
      try {
        const pending = client.fetchQuery({
          queryKey: key,
          queryKeyHashFn: a,
          queryFn: () =>
            new Promise<number>((resolve) => {
              finish = resolve;
            }),
        });
        expect(await client.fetchQuery({ queryKey: key, queryKeyHashFn: b, queryFn: async () => 2 })).toBe(2);
        finish(1);
        await pending;
        expect(client.getQueryCache().get(a(key))?.state.data).toBe(1);
        expect(client.getQueryCache().get(b(key))?.state.data).toBe(2);
        expect(a(key)).not.toBe(historyPersonalCacheHash(null)(key));
        expect(a(key)).not.toBe(historyPersonalCacheHash({ email: 'same@example.test' })(key));
      } finally {
        client.clear();
      }
    });
  }

  it('switches an active observer without retaining another account result', async () => {
    const client = new QueryClient();
    const key = [['historyRouter', 'overview'], { input: {}, type: 'query' }];
    const a = historyPersonalCacheHash({ sub: 'a', email: 'a@example.test' });
    const b = historyPersonalCacheHash({ sub: 'b', email: 'b@example.test' });
    let finishB!: (value: string) => void;
    const observer = new QueryObserver(client, { queryKey: key, queryKeyHashFn: a, queryFn: async () => 'private A', staleTime: 0, gcTime: 0 });
    const unsubscribe = observer.subscribe(() => {});
    try {
      await observer.refetch();
      expect(observer.getCurrentResult().data).toBe('private A');
      observer.setOptions({
        queryKey: key,
        queryKeyHashFn: b,
        queryFn: () =>
          new Promise<string>((resolve) => {
            finishB = resolve;
          }),
        staleTime: 0,
        gcTime: 0,
      });
      expect(observer.getCurrentResult().data).toBeUndefined();
      expect(observer.getCurrentResult().isPending).toBe(true);
      finishB('private B');
      await observer.refetch();
      expect(observer.getCurrentResult().data).toBe('private B');
    } finally {
      unsubscribe();
      observer.destroy();
      client.clear();
    }
  });
});
