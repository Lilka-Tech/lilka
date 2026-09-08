import { describe, expect, it, mock } from 'bun:test';
import { InputService } from '@/server/lilka/tools/outbound/tools/system/computer-use/input/input.service';
import {
  GlobalRobotStrategy,
  type InputResult,
  type InputStrategy,
  type InputTarget,
} from '@/server/lilka/tools/outbound/tools/system/computer-use/input/input.strategy';
import type { ClickOptions, DragOptions, KeyOptions } from '@/server/lilka/tools/outbound/tools/system/computer-use/types';

const makeRobot = () => ({
  moveMouse: mock((_x: number, _y: number) => {}),
  mouseClick: mock((_b?: string) => {}),
  mouseToggle: mock((_d: 'down' | 'up') => {}),
  typeString: mock((_t: string) => {}),
  keyTap: mock((_k: string, _m?: string[]) => {}),
});

describe('GlobalRobotStrategy', () => {
  it('moves then clicks the requested number of times and reports foreground-global', async () => {
    const robot = makeRobot();
    const strategy = new GlobalRobotStrategy(robot);
    const result = await strategy.click({ x: 10, y: 20, button: 'right', clickCount: 2 });

    expect(robot.moveMouse).toHaveBeenCalledWith(10, 20);
    expect(robot.mouseClick).toHaveBeenCalledTimes(2);
    expect(robot.mouseClick).toHaveBeenCalledWith('right');
    expect(result).toEqual({ mode: 'foreground-global' });
  });

  it('drag toggles down at the start and up at the end', async () => {
    const robot = makeRobot();
    const strategy = new GlobalRobotStrategy(robot);
    const result = await strategy.drag({ startX: 0, startY: 0, endX: 100, endY: 100 });

    expect(robot.moveMouse).toHaveBeenNthCalledWith(1, 0, 0);
    expect(robot.mouseToggle).toHaveBeenNthCalledWith(1, 'down');
    expect(robot.moveMouse).toHaveBeenNthCalledWith(2, 100, 100);
    expect(robot.mouseToggle).toHaveBeenNthCalledWith(2, 'up');
    expect(result).toEqual({ mode: 'foreground-global' });
  });

  it('type and key forward to robotjs and report foreground-global', async () => {
    const robot = makeRobot();
    const strategy = new GlobalRobotStrategy(robot);
    expect(await strategy.type('hi')).toEqual({ mode: 'foreground-global' });
    expect(robot.typeString).toHaveBeenCalledWith('hi');
    expect(await strategy.key({ key: 'c', modifiers: ['command'] })).toEqual({ mode: 'foreground-global' });
    expect(robot.keyTap).toHaveBeenCalledWith('c', ['command']);
  });
});

describe('InputService delegation', () => {
  const recordingStrategy = () => {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const result: InputResult = { mode: 'background-ax' };
    const strategy: InputStrategy = {
      click: async (o: ClickOptions, t?: InputTarget) => {
        calls.push({ method: 'click', args: [o, t] });
        return result;
      },
      move: async (x: number, y: number, t?: InputTarget) => {
        calls.push({ method: 'move', args: [x, y, t] });
        return result;
      },
      drag: async (o: DragOptions, t?: InputTarget) => {
        calls.push({ method: 'drag', args: [o, t] });
        return result;
      },
      type: async (s: string, t?: InputTarget) => {
        calls.push({ method: 'type', args: [s, t] });
        return result;
      },
      key: async (o: KeyOptions, t?: InputTarget) => {
        calls.push({ method: 'key', args: [o, t] });
        return result;
      },
    };
    return { strategy, calls, result };
  };

  it('animates the overlay before delegating a click and returns the strategy mode', async () => {
    const { strategy, calls } = recordingStrategy();
    const animatePathTo = mock(async (_x: number, _y: number) => {});
    const input = new InputService(strategy, { animatePathTo });

    const result = await input.click({ x: 5, y: 6 }, { appName: 'Notes' });
    expect(animatePathTo).toHaveBeenCalledWith(5, 6);
    expect(calls[0]).toEqual({ method: 'click', args: [{ x: 5, y: 6 }, { appName: 'Notes' }] });
    expect(result).toEqual({ mode: 'background-ax' });
  });

  it('drag animates both endpoints before delegating', async () => {
    const { strategy } = recordingStrategy();
    const animatePathTo = mock(async (_x: number, _y: number) => {});
    const input = new InputService(strategy, { animatePathTo });
    await input.drag({ startX: 0, startY: 0, endX: 9, endY: 9 });
    expect(animatePathTo).toHaveBeenNthCalledWith(1, 0, 0);
    expect(animatePathTo).toHaveBeenNthCalledWith(2, 9, 9);
  });

  it('type/key do not animate the overlay', async () => {
    const { strategy, calls } = recordingStrategy();
    const animatePathTo = mock(async (_x: number, _y: number) => {});
    const input = new InputService(strategy, { animatePathTo });
    await input.type('x');
    await input.key({ key: 'enter' });
    expect(animatePathTo).not.toHaveBeenCalled();
    expect(calls.map((c) => c.method)).toEqual(['type', 'key']);
  });

  it('accepts a bare RobotLike for backward compatibility (wraps in GlobalRobotStrategy)', async () => {
    const robot = makeRobot();
    const input = new InputService(robot);
    const result = await input.move(1, 2);
    expect(robot.moveMouse).toHaveBeenCalledWith(1, 2);
    expect(result).toEqual({ mode: 'foreground-global' });
  });
});
