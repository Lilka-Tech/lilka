import { describe, expect, it, mock } from 'bun:test';
import type { CursorOverlayPort } from '@/server/lilka/tools/domain/contracts/cursor-overlay.port';
import { InputService } from '@/server/lilka/tools/outbound/tools/system/computer-use/input/input.service';
import { createOverlaySink, inputModeForPlatform } from '@/server/lilka/tools/outbound/tools/system/computer-use/input/overlay-sink';

function makeOverlayPort() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const port: CursorOverlayPort = {
    show: mock(async () => {
      calls.push({ method: 'show', args: [] });
    }),
    hide: mock(async () => {
      calls.push({ method: 'hide', args: [] });
    }),
    moveTo: mock(async (p: unknown) => {
      calls.push({ method: 'moveTo', args: [p] });
    }),
    animatePath: mock(async (p: unknown) => {
      calls.push({ method: 'animatePath', args: [p] });
    }),
    setState: mock(async (s: unknown) => {
      calls.push({ method: 'setState', args: [s] });
    }),
  };
  return { port, calls };
}

function makeRobot() {
  return {
    moveMouse: mock((_x: number, _y: number) => {}),
    mouseClick: mock((_b?: string) => {}),
    mouseToggle: mock((_d: 'down' | 'up') => {}),
    typeString: mock((_t: string) => {}),
    keyTap: mock((_k: string, _m?: string[]) => {}),
  };
}

describe('inputModeForPlatform', () => {
  it('is background on macOS and foreground elsewhere', () => {
    expect(inputModeForPlatform('macos')).toBe('background');
    expect(inputModeForPlatform('windows')).toBe('foreground');
    expect(inputModeForPlatform('unsupported')).toBe('foreground');
  });
});

describe('createOverlaySink + InputService integration', () => {
  it('shows the cursor, enters thinking, animates to the target, then idles before a click', async () => {
    const { port, calls } = makeOverlayPort();
    const robot = makeRobot();
    const input = new InputService(robot, createOverlaySink(port));

    await input.click({ x: 120, y: 80 });

    // Overlay choreography happened before the real click.
    expect(calls.map((c) => c.method)).toEqual(['show', 'setState', 'animatePath', 'setState']);
    expect(calls[1].args[0]).toBe('thinking');
    expect(calls[2].args[0]).toEqual([{ x: 120, y: 80 }]);
    expect(calls[3].args[0]).toBe('idle');
    // The real input still fired.
    expect(robot.moveMouse).toHaveBeenCalledWith(120, 80);
    expect(robot.mouseClick).toHaveBeenCalledTimes(1);
  });

  it('animates to both endpoints on drag', async () => {
    const { port, calls } = makeOverlayPort();
    const robot = makeRobot();
    const input = new InputService(robot, createOverlaySink(port));

    await input.drag({ startX: 0, startY: 0, endX: 200, endY: 100 });

    const animatePaths = calls.filter((c) => c.method === 'animatePath').map((c) => c.args[0]);
    expect(animatePaths).toEqual([[{ x: 0, y: 0 }], [{ x: 200, y: 100 }]]);
    expect(robot.mouseToggle).toHaveBeenNthCalledWith(1, 'down');
    expect(robot.mouseToggle).toHaveBeenNthCalledWith(2, 'up');
  });

  it('setThinking toggles overlay state', async () => {
    const { port, calls } = makeOverlayPort();
    const sink = createOverlaySink(port);
    await sink.setThinking?.(true);
    await sink.setThinking?.(false);
    expect(calls.map((c) => c.args[0])).toEqual(['thinking', 'idle']);
  });
});
