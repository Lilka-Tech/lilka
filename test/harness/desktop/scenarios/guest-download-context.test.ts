import { expect, test } from 'bun:test';
import { configureGuestDownloadContext, GuestDownloadCapabilityError } from './guest-download-context.mjs';

function fixture(targetInfos: any[]) {
  const commands: any[] = [],
    listeners = new Map<string, Function>();
  return {
    commands,
    listeners,
    send: async (method: string, params?: any) => {
      commands.push({ method, params });
      if (method === 'Target.getTargets') return { targetInfos };
      return {};
    },
    on: (name: string, fn: Function) => listeners.set(name, fn),
    off: (name: string) => listeners.delete(name),
  };
}
test('SC31 download config selects exact guest URL persistent context, not host default, and cleans/cancels in same context', async () => {
  const url = 'http://127.0.0.1:12345/D';
  const cdp = fixture([
    { targetId: 'main', type: 'page', url: 'file:///app/index.html', browserContextId: 'host-context' },
    { targetId: 'guest-D', type: 'webview', url, browserContextId: 'persist-project-context' },
  ]);
  const config = await configureGuestDownloadContext(cdp, { url, downloadPath: '/private/tmp/harness/artifacts' });
  expect(cdp.commands[1]).toEqual({
    method: 'Browser.setDownloadBehavior',
    params: { behavior: 'allow', downloadPath: '/private/tmp/harness/artifacts', browserContextId: 'persist-project-context', eventsEnabled: true },
  });
  expect(config.evidence).toMatchObject({ targetId: 'guest-D', targetUrl: url, browserContextId: 'persist-project-context', configurationAcknowledged: true });
  cdp.listeners.get('Browser.downloadWillBegin')!({ guid: 'unrelated', url: 'https://external.invalid/download' });
  cdp.listeners.get('Browser.downloadWillBegin')!({ guid: 'held-fixture', url: 'http://127.0.0.1:12345/download' });
  await config.close();
  expect(cdp.commands[2]).toEqual({ method: 'Browser.cancelDownload', params: { guid: 'held-fixture', browserContextId: 'persist-project-context' } });
  expect(cdp.commands[3]).toEqual({ method: 'Browser.setDownloadBehavior', params: { behavior: 'default', browserContextId: 'persist-project-context' } });
  expect(config.evidence.cancelledGuids).toEqual(['held-fixture']);
  expect(cdp.listeners.size).toBe(0);
});
test('SC31 completed download is not cancelled; selection ambiguity fails rather than becoming unavailable', async () => {
  const target = { targetId: 'guest', type: 'page', url: 'http://127.0.0.1:1/A', browserContextId: 'guest-context' };
  const cdp = fixture([target]);
  const config = await configureGuestDownloadContext(cdp, { url: target.url, downloadPath: '/private/tmp/harness' });
  cdp.listeners.get('Browser.downloadWillBegin')!({ guid: 'finished', url: 'http://127.0.0.1:1/download' });
  cdp.listeners.get('Browser.downloadProgress')!({ guid: 'finished', state: 'completed', receivedBytes: 65536, totalBytes: 65536 });
  await config.close();
  expect(cdp.commands.some((row) => row.method === 'Browser.cancelDownload')).toBe(false);
  await expect(configureGuestDownloadContext(fixture([target, target]), { url: target.url, downloadPath: '/tmp/fixture' })).rejects.toThrow('NOT_UNIQUE');
  try {
    await configureGuestDownloadContext(fixture([{ ...target, browserContextId: undefined }]), { url: target.url, downloadPath: '/tmp/fixture' });
    throw Error('must reject');
  } catch (error) {
    expect(error).toBeInstanceOf(GuestDownloadCapabilityError);
  }
});
test('SC31 configuration errors do not hide wrong parameters or target failures as unsupported capability', async () => {
  const cdp = fixture([{ targetId: 'guest', type: 'webview', url: 'http://127.0.0.1:1/A', browserContextId: 'guest-context' }]);
  const original = cdp.send;
  cdp.send = async (method, params) => {
    if (method === 'Browser.setDownloadBehavior') throw Error('Invalid parameters');
    return original(method, params);
  };
  await expect(configureGuestDownloadContext(cdp, { url: 'http://127.0.0.1:1/A', downloadPath: '/tmp/fixture' })).rejects.toThrow('Invalid parameters');
  expect(cdp.listeners.size).toBe(0);
});

test('SC31 Target persistent context may be native Electron and uncontrollable; exact pre-ack refusal retains proof without host fallback', async () => {
  const url = 'http://127.0.0.1:1/D',
    id = '732F_NATIVE_CONTEXT';
  const cdp = fixture([{ targetId: 'real-guest', type: 'webview', url, browserContextId: id }]);
  const original = cdp.send;
  cdp.send = async (method, params) => {
    if (method === 'Browser.setDownloadBehavior') {
      cdp.commands.push({ method, params });
      throw Error(`Protocol error (Browser.setDownloadBehavior): Failed to find browser context for id ${id}`);
    }
    return original(method, params);
  };
  try {
    await configureGuestDownloadContext(cdp, { url, downloadPath: '/tmp/private-fixture' });
    throw Error('must refuse');
  } catch (error) {
    expect(error).toBeInstanceOf(GuestDownloadCapabilityError);
    expect(error.message).toContain('UNSUPPORTED_NATIVE_CONTEXT');
    expect(error.evidence).toMatchObject({ targetId: 'real-guest', targetUrl: url, browserContextId: id, configurationAcknowledged: false });
  }
  expect(cdp.commands.filter((row) => row.method === 'Browser.setDownloadBehavior')).toHaveLength(1);
  expect(cdp.commands[1].params.browserContextId).toBe(id);
  expect(cdp.listeners.size).toBe(0);
  const wrong = fixture([{ targetId: 'real-guest', type: 'webview', url, browserContextId: id }]);
  const initial = wrong.send;
  wrong.send = async (method, params) => {
    if (method === 'Browser.setDownloadBehavior') throw Error('Failed to find browser context for id ANOTHER_CONTEXT');
    return initial(method, params);
  };
  try {
    await configureGuestDownloadContext(wrong, { url, downloadPath: '/tmp/private-fixture' });
    throw Error('must refuse');
  } catch (error) {
    expect(error).not.toBeInstanceOf(GuestDownloadCapabilityError);
  }
});
