import { afterEach, describe, expect, it, mock } from 'bun:test';
import { type OverlayLike, type StartedBridge, startCursorOverlayBridge, translateCommand } from '@/client/lilka/electron/cursor-overlay-bridge';

function makeOverlay(): OverlayLike & { calls: Array<{ method: string; args: unknown[] }> } {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  return {
    calls,
    show: mock(() => calls.push({ method: 'show', args: [] })),
    hide: mock(() => calls.push({ method: 'hide', args: [] })),
    moveTo: mock((p: unknown) => calls.push({ method: 'moveTo', args: [p] })),
    animatePath: mock((p: unknown) => calls.push({ method: 'animatePath', args: [p] })),
    setState: mock((s: unknown) => calls.push({ method: 'setState', args: [s] })),
  };
}

describe('translateCommand', () => {
  it('dispatches each recognized command', () => {
    const overlay = makeOverlay();
    expect(translateCommand(overlay, { command: 'show' })).toBe(true);
    expect(translateCommand(overlay, { command: 'hide' })).toBe(true);
    expect(translateCommand(overlay, { command: 'moveTo', point: { x: 1, y: 2 } })).toBe(true);
    expect(translateCommand(overlay, { command: 'animatePath', points: [{ x: 0, y: 0 }] })).toBe(true);
    expect(translateCommand(overlay, { command: 'state', state: 'thinking' })).toBe(true);
    expect(overlay.calls.map((c) => c.method)).toEqual(['show', 'hide', 'moveTo', 'animatePath', 'setState']);
  });

  it('rejects malformed or unknown commands', () => {
    const overlay = makeOverlay();
    expect(translateCommand(overlay, null)).toBe(false);
    expect(translateCommand(overlay, { command: 'nope' })).toBe(false);
    expect(translateCommand(overlay, { command: 'moveTo' })).toBe(false);
    expect(translateCommand(overlay, { command: 'animatePath', points: 'x' })).toBe(false);
    expect(translateCommand(overlay, { command: 'state', state: 'bogus' })).toBe(false);
    expect(overlay.calls.length).toBe(0);
  });

  it('rejects an invalid cursorId (too long, wrong chars, or non-string)', () => {
    const overlay = makeOverlay();
    expect(translateCommand(overlay, { command: 'show', cursorId: 'a'.repeat(65) })).toBe(false);
    expect(translateCommand(overlay, { command: 'show', cursorId: 'bad id!' })).toBe(false);
    expect(translateCommand(overlay, { command: 'show', cursorId: '../etc' })).toBe(false);
    expect(translateCommand(overlay, { command: 'show', cursorId: 42 })).toBe(false);
    expect(translateCommand(overlay, { command: 'show', cursorId: '' })).toBe(false);
    expect(overlay.calls.length).toBe(0);
    // A valid id is still accepted.
    expect(translateCommand(overlay, { command: 'show', cursorId: 'agent_1.task-2' })).toBe(true);
  });

  it('forwards cursorId to the overlay (default when absent)', () => {
    const seen: Array<{ method: string; cursorId: unknown }> = [];
    const overlay: OverlayLike = {
      show: (id?: string) => seen.push({ method: 'show', cursorId: id }),
      hide: (id?: string) => seen.push({ method: 'hide', cursorId: id }),
      moveTo: (_p: unknown, id?: string) => seen.push({ method: 'moveTo', cursorId: id }),
      animatePath: (_p: unknown, id?: string) => seen.push({ method: 'animatePath', cursorId: id }),
      setState: (_s: unknown, id?: string) => seen.push({ method: 'setState', cursorId: id }),
    };
    translateCommand(overlay, { command: 'show', cursorId: 'agent-1' });
    translateCommand(overlay, { command: 'moveTo', point: { x: 1, y: 1 }, cursorId: 'agent-2' });
    translateCommand(overlay, { command: 'hide' });
    expect(seen).toEqual([
      { method: 'show', cursorId: 'agent-1' },
      { method: 'moveTo', cursorId: 'agent-2' },
      { method: 'hide', cursorId: 'default' },
    ]);
  });
});

describe('startCursorOverlayBridge (loopback round-trip)', () => {
  let bridge: StartedBridge | null = null;

  afterEach(() => {
    bridge?.close();
    bridge = null;
  });

  it('accepts a valid token and dispatches the command', async () => {
    const overlay = makeOverlay();
    bridge = await startCursorOverlayBridge(overlay);
    expect(bridge.port).toBeGreaterThan(0);
    expect(bridge.token.length).toBeGreaterThan(0);

    const res = await fetch(`http://${bridge.host}:${bridge.port}/overlay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-lilka-overlay-token': bridge.token },
      body: JSON.stringify({ command: 'moveTo', point: { x: 42, y: 7 } }),
    });
    expect(res.status).toBe(200);
    expect(overlay.calls).toContainEqual({ method: 'moveTo', args: [{ x: 42, y: 7 }] });
  });

  it('rejects a missing/invalid token with 401', async () => {
    const overlay = makeOverlay();
    bridge = await startCursorOverlayBridge(overlay);
    const res = await fetch(`http://${bridge.host}:${bridge.port}/overlay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-lilka-overlay-token': 'wrong' },
      body: JSON.stringify({ command: 'show' }),
    });
    expect(res.status).toBe(401);
    expect(overlay.calls.length).toBe(0);
  });

  it('returns 400 for unknown commands and 404 for other routes', async () => {
    const overlay = makeOverlay();
    bridge = await startCursorOverlayBridge(overlay);
    const bad = await fetch(`http://${bridge.host}:${bridge.port}/overlay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-lilka-overlay-token': bridge.token },
      body: JSON.stringify({ command: 'nope' }),
    });
    expect(bad.status).toBe(400);

    const notFound = await fetch(`http://${bridge.host}:${bridge.port}/other`, {
      method: 'GET',
    });
    expect(notFound.status).toBe(404);
  });
});
