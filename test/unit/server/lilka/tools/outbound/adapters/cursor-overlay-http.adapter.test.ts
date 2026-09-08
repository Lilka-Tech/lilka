import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { CursorOverlayHttpAdapter } from '@/server/lilka/tools/outbound/adapters/cursor-overlay-http.adapter';

function makeConfig(values: Record<string, unknown>) {
  return { get: (key: string) => values[key] } as unknown as import('@nestjs/config').ConfigService;
}

describe('CursorOverlayHttpAdapter', () => {
  const originalFetch = globalThis.fetch;
  let fetchMock: ReturnType<typeof mock>;

  beforeEach(() => {
    fetchMock = mock(async () => new Response(null, { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('posts commands with the token when configured', async () => {
    const adapter = new CursorOverlayHttpAdapter(
      makeConfig({
        LILKA_CURSOR_OVERLAY_HOST: '127.0.0.1',
        LILKA_CURSOR_OVERLAY_PORT: 51234,
        LILKA_CURSOR_OVERLAY_TOKEN: 'secret-token',
      }),
    );

    await adapter.moveTo({ x: 5, y: 9 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:51234/overlay');
    expect((init.headers as Record<string, string>)['x-lilka-overlay-token']).toBe('secret-token');
    expect(JSON.parse(init.body as string)).toEqual({ command: 'moveTo', cursorId: 'default', point: { x: 5, y: 9 } });
  });

  it('forwards an explicit cursorId for parallel cursors', async () => {
    const adapter = new CursorOverlayHttpAdapter(
      makeConfig({
        LILKA_CURSOR_OVERLAY_HOST: '127.0.0.1',
        LILKA_CURSOR_OVERLAY_PORT: 51234,
        LILKA_CURSOR_OVERLAY_TOKEN: 'secret-token',
      }),
    );

    await adapter.animatePath([{ x: 1, y: 2 }], 'agent-42');
    await adapter.setState('thinking', 'agent-42');

    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string)).toEqual({ command: 'animatePath', cursorId: 'agent-42', points: [{ x: 1, y: 2 }] });
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body as string)).toEqual({ command: 'state', cursorId: 'agent-42', state: 'thinking' });
  });

  it('is a no-op when port or token are missing', async () => {
    const adapter = new CursorOverlayHttpAdapter(
      makeConfig({
        LILKA_CURSOR_OVERLAY_HOST: '127.0.0.1',
        LILKA_CURSOR_OVERLAY_PORT: 0,
        LILKA_CURSOR_OVERLAY_TOKEN: '',
      }),
    );

    await adapter.show();
    await adapter.setState('thinking');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never throws when the bridge is unreachable', async () => {
    fetchMock = mock(async () => {
      throw new Error('ECONNREFUSED');
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new CursorOverlayHttpAdapter(
      makeConfig({
        LILKA_CURSOR_OVERLAY_HOST: '127.0.0.1',
        LILKA_CURSOR_OVERLAY_PORT: 51234,
        LILKA_CURSOR_OVERLAY_TOKEN: 'secret-token',
      }),
    );

    await expect(adapter.animatePath([{ x: 0, y: 0 }])).resolves.toBeUndefined();
  });
});
