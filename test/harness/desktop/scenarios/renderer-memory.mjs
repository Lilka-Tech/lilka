/** Runtime/CDP observations only: no GC, snapshots, content or React introspection. */
export async function observeRendererMemory(page, { connect = () => page.context().newCDPSession(page), now = () => new Date().toISOString() } = {}) {
  const observedAtUtc = now();
  let session;
  let result;
  try {
    session = await connect();
    const [heap, dom] = await Promise.allSettled([session.send('Runtime.getHeapUsage'), session.send('Memory.getDOMCounters')]);
    const fields = ['usedSize', 'totalSize', 'embedderHeapUsedSize', 'backingStorageSize'];
    const heapBytes = {};
    if (heap.status === 'fulfilled')
      for (const name of fields) {
        const value = heap.value[name];
        if (value !== undefined) {
          if (!Number.isSafeInteger(value) || value < 0) throw new Error(`RENDERER_HEAP_INVALID:${name}`);
          heapBytes[name] = value;
        }
      }
    const domCounters = {};
    if (dom.status === 'fulfilled')
      for (const name of ['documents', 'nodes', 'jsEventListeners']) {
        const value = dom.value[name];
        if (!Number.isSafeInteger(value) || value < 0) throw new Error(`RENDERER_DOM_INVALID:${name}`);
        domCounters[name] = value;
      }
    const heapAvailable = heap.status === 'fulfilled' && Number.isSafeInteger(heapBytes.usedSize) && Number.isSafeInteger(heapBytes.totalSize);
    const domAvailable = dom.status === 'fulfilled';
    result = {
      status: heapAvailable && domAvailable ? 'available' : 'partial-unavailable',
      observedAtUtc,
      source: 'Chromium CDP Runtime.getHeapUsage + Memory.getDOMCounters; no forced GC',
      heap: heapAvailable
        ? { status: 'available', bytes: heapBytes }
        : { status: 'unavailable', reason: heap.status === 'rejected' ? String(heap.reason?.message ?? heap.reason) : 'required-fields-unavailable' },
      dom: domAvailable ? { status: 'available', ...domCounters } : { status: 'unavailable', reason: String(dom.reason?.message ?? dom.reason) },
      physicalHeapOrLeakProof: false,
    };
  } catch (error) {
    result = { status: 'unavailable', observedAtUtc, reason: String(error?.message ?? error), physicalHeapOrLeakProof: false };
  } finally {
    if (session) {
      try {
        await session.detach();
      } catch (error) {
        result = { ...result, status: 'partial-unavailable', sessionCleanupError: String(error?.message ?? error) };
      }
    }
  }
  return result;
}
