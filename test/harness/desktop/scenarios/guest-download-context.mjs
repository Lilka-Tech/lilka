export class GuestDownloadCapabilityError extends Error {
  name = 'GuestDownloadCapabilityError';
  constructor(message, evidence) {
    super(message);
    this.evidence = evidence;
  }
}
function unsupported(error) {
  return /(?:method.*not found|wasn't found|not supported|unsupported|not implemented)/i.test(String(error?.message));
}
/** Select the actual persistent guest partition, never the host's default context. */
export async function configureGuestDownloadContext(cdp, { url, downloadPath }) {
  let targets;
  try {
    targets = await cdp.send('Target.getTargets');
  } catch (error) {
    if (unsupported(error)) throw new GuestDownloadCapabilityError(`TARGET_DISCOVERY_UNAVAILABLE:${error.message}`);
    throw error;
  }
  const matches = (targets.targetInfos ?? []).filter((target) => target.url === url && ['page', 'webview'].includes(target.type));
  if (matches.length !== 1) throw new Error(`GUEST_DOWNLOAD_TARGET_NOT_UNIQUE:${matches.length}`);
  const target = matches[0];
  if (typeof target.browserContextId !== 'string' || !target.browserContextId) throw new GuestDownloadCapabilityError('GUEST_BROWSER_CONTEXT_ID_UNAVAILABLE');
  const browserContextId = target.browserContextId;
  const evidence = {
    targetId: target.targetId,
    targetUrl: target.url,
    targetType: target.type,
    browserContextId,
    configurationAcknowledged: false,
    events: [],
    cancelledGuids: [],
  };
  const pending = new Set();
  const begin = (event) => {
    if (event.url !== new URL('/download', url).href) return;
    pending.add(event.guid);
    if (evidence.events.length < 32) evidence.events.push({ type: 'begin', guid: event.guid, url: event.url });
  };
  const progress = (event) => {
    if (!pending.has(event.guid)) return;
    if (evidence.events.length < 32)
      evidence.events.push({ type: 'progress', guid: event.guid, state: event.state, receivedBytes: event.receivedBytes, totalBytes: event.totalBytes });
    if (['completed', 'canceled'].includes(event.state)) pending.delete(event.guid);
  };
  cdp.on('Browser.downloadWillBegin', begin);
  cdp.on('Browser.downloadProgress', progress);
  try {
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath, browserContextId, eventsEnabled: true });
    evidence.configurationAcknowledged = true;
  } catch (error) {
    cdp.off('Browser.downloadWillBegin', begin);
    cdp.off('Browser.downloadProgress', progress);
    const nativeContext = String(error?.message).match(/Failed to find browser context for id ([^\s]+)\s*$/);
    if (nativeContext?.[1] === browserContextId) throw new GuestDownloadCapabilityError(`UNSUPPORTED_NATIVE_CONTEXT:${error.message}`, evidence);
    if (unsupported(error)) throw new GuestDownloadCapabilityError(`CONTEXT_DOWNLOAD_BEHAVIOR_UNAVAILABLE:${error.message}`, evidence);
    throw error;
  }
  return {
    evidence,
    async close() {
      try {
        for (const guid of pending) {
          await cdp.send('Browser.cancelDownload', { guid, browserContextId });
          evidence.cancelledGuids.push(guid);
        }
        await cdp.send('Browser.setDownloadBehavior', { behavior: 'default', browserContextId });
      } finally {
        cdp.off('Browser.downloadWillBegin', begin);
        cdp.off('Browser.downloadProgress', progress);
      }
    },
  };
}
