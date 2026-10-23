import { createTRPCClient, createWSClient, wsLink } from '@trpc/client';

(window as any).__subscriptionQaPromise = (async () => {
  const streams: EventSource[] = [];
  await Promise.all(
    Array.from(
      { length: 6 },
      (_, index) =>
        new Promise<void>((resolve, reject) => {
          const source = new EventSource(`/events?index=${index}`);
          streams.push(source);
          source.onmessage = () => resolve();
          source.onerror = () => reject(new Error('SSE fixture failed'));
        }),
    ),
  );
  const baselineStarted = performance.now();
  let baselineBlocked = false;
  try {
    await fetch('/ping', { signal: AbortSignal.timeout(750) });
  } catch {
    baselineBlocked = true;
  }
  const baselineMs = performance.now() - baselineStarted;
  for (const source of streams) source.close();
  const ws = createWSClient({ url: `${location.origin.replace('http', 'ws')}/trpc` });
  const client = createTRPCClient<any>({ links: [wsLink({ client: ws })] });
  const subscriptions: Array<{ unsubscribe(): void }> = [];
  await Promise.all(
    Array.from(
      { length: 12 },
      () =>
        new Promise<void>((resolve, reject) => {
          subscriptions.push((client as any).events.subscribe(undefined, { onData: () => resolve(), onError: reject }));
        }),
    ),
  );
  const samples: number[] = [];
  for (let index = 0; index < 10; index++) {
    const started = performance.now();
    if ((await (await fetch('/ping', { signal: AbortSignal.timeout(750) })).text()) !== 'ready') throw new Error('Unexpected response');
    samples.push(performance.now() - started);
  }
  const activeStreams = Number(await (await fetch('/active')).text());
  for (const subscription of subscriptions) subscription.unsubscribe();
  ws.close();
  return {
    baselineBlocked,
    baselineMs,
    activeStreams,
    fixedMaxMs: Math.max(...samples),
    fixedMeanMs: samples.reduce((sum, value) => sum + value, 0) / samples.length,
    samples,
  };
})();
