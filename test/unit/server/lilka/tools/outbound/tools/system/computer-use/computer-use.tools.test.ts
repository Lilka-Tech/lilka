import { beforeEach, describe, expect, it, mock } from 'bun:test';

// computer_click/move/drag/type/key genuinely control the real mouse/keyboard via
// @jitsi/robotjs. None of that should run for real inside an automated test (it
// would move the developer's mouse and type into whatever window has focus), so
// robotjs is mocked here. Note: Bun's mock.module does not intercept node:
// builtins (like node:child_process) when they're required from a *different*
// file than the one that registered the mock, so computer_open_app/list_windows/
// get_accessibility_tree (all read-only or targeting the always-running Finder)
// are exercised for real below instead, alongside computer_screenshot in
// computer-use.tools.screenshot.test.ts.
const robotMock = {
  moveMouse: mock((_x: number, _y: number) => {}),
  mouseClick: mock((_button?: string) => {}),
  mouseToggle: mock((_down: 'down' | 'up') => {}),
  typeString: mock((_text: string) => {}),
  keyTap: mock((_key: string, _modifiers?: string[]) => {}),
};
mock.module('@jitsi/robotjs', () => robotMock);

const { ComputerUseToolsProvider } = require('@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools') as {
  ComputerUseToolsProvider: new (
    factory?: import('@/server/lilka/tools/outbound/tools/system/computer-use/service.factory').ComputerUseServiceFactory,
  ) => import('@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools').ComputerUseToolsProvider;
};
const { ComputerUseServiceFactory } = require('@/server/lilka/tools/outbound/tools/system/computer-use/service.factory') as {
  ComputerUseServiceFactory: new (
    platform?: 'macos' | 'windows' | 'unsupported',
    overrides?: { loadNative?: () => null },
  ) => import('@/server/lilka/tools/outbound/tools/system/computer-use/service.factory').ComputerUseServiceFactory;
};

// Force the GLOBAL robotjs strategy so mouse/keyboard assertions are
// deterministic regardless of whether the native addon happens to be built on
// the host running the suite. (Targeted-macos strategy selection is covered by
// service.factory tests with an injected addon.)
const globalFactory = () => new ComputerUseServiceFactory('macos', { loadNative: () => null });
const newProvider = () => new ComputerUseToolsProvider(globalFactory());
// For mouse/keyboard tests (no appName): the anonymous deny-list check resolves
// the frontmost app via osascript. Stub only that lookup so these tests are
// hermetic and never blocked by whatever app is frontmost on the test host.
// (Kept separate from newProvider so the shell-backed open_app/list_windows
// tests still exercise the real execAsync.)
const newMouseProvider = () => {
  const provider = new ComputerUseToolsProvider(globalFactory());
  Object.defineProperty(provider, 'resolveFrontmostApp', { value: async () => 'TextEdit' });
  return provider;
};

beforeEach(() => {
  for (const fn of Object.values(robotMock)) fn.mockClear();
});

describe('ComputerUseToolsProvider — mouse/keyboard (mocked robotjs)', () => {
  it('computer_click moves the mouse then clicks the requested number of times', async () => {
    const tools = newMouseProvider().build();
    const result = await tools.computer_click.execute!({ x: 10, y: 20, button: 'right', clickCount: 2 }, undefined);

    expect(robotMock.moveMouse).toHaveBeenCalledWith(10, 20);
    expect(robotMock.mouseClick).toHaveBeenCalledTimes(2);
    expect(robotMock.mouseClick).toHaveBeenCalledWith('right');
    expect(result).toEqual({ action: 'click', x: 10, y: 20, button: 'right', clickCount: 2, mode: 'foreground-global' });
  });

  it('computer_click defaults to a single left click', async () => {
    const tools = newMouseProvider().build();
    const result = await tools.computer_click.execute!({ x: 1, y: 2 }, undefined);

    expect(robotMock.mouseClick).toHaveBeenCalledTimes(1);
    expect(robotMock.mouseClick).toHaveBeenCalledWith('left');
    expect(result).toEqual({ action: 'click', x: 1, y: 2, button: 'left', clickCount: 1, mode: 'foreground-global' });
  });

  it('computer_move only moves the cursor without clicking', async () => {
    const tools = newMouseProvider().build();
    const result = await tools.computer_move.execute!({ x: 5, y: 6 }, undefined);

    expect(robotMock.moveMouse).toHaveBeenCalledWith(5, 6);
    expect(robotMock.mouseClick).not.toHaveBeenCalled();
    expect(result).toEqual({ action: 'move', x: 5, y: 6, mode: 'foreground-global' });
  });

  it('computer_drag moves to the start, holds the button, moves to the end, then releases', async () => {
    const tools = newMouseProvider().build();
    const result = await tools.computer_drag.execute!({ startX: 0, startY: 0, endX: 100, endY: 100 }, undefined);

    expect(robotMock.moveMouse).toHaveBeenNthCalledWith(1, 0, 0);
    expect(robotMock.mouseToggle).toHaveBeenNthCalledWith(1, 'down');
    expect(robotMock.moveMouse).toHaveBeenNthCalledWith(2, 100, 100);
    expect(robotMock.mouseToggle).toHaveBeenNthCalledWith(2, 'up');
    expect(result).toEqual({ action: 'drag', from: { x: 0, y: 0 }, to: { x: 100, y: 100 }, mode: 'foreground-global' });
  });

  it('computer_type forwards the exact text to robotjs', async () => {
    const tools = newMouseProvider().build();
    const result = await tools.computer_type.execute!({ text: 'hello lilka' }, undefined);

    expect(robotMock.typeString).toHaveBeenCalledWith('hello lilka');
    expect(result).toEqual({ action: 'type', length: 'hello lilka'.length, mode: 'foreground-global' });
  });

  it('computer_key presses a key with modifiers', async () => {
    const tools = newMouseProvider().build();
    const result = await tools.computer_key.execute!({ key: 'c', modifiers: ['command'] }, undefined);

    expect(robotMock.keyTap).toHaveBeenCalledWith('c', ['command']);
    expect(result).toEqual({ action: 'key', key: 'c', modifiers: ['command'], mode: 'foreground-global' });
  });

  it('computer_key defaults to no modifiers', async () => {
    const tools = newMouseProvider().build();
    await tools.computer_key.execute!({ key: 'enter' }, undefined);
    expect(robotMock.keyTap).toHaveBeenCalledWith('enter', []);
  });
});

describe('ComputerUseToolsProvider — shell-backed tools (real, safe targets only)', () => {
  it('computer_open_app opens/activates Finder (always running, so this is a safe no-op)', async () => {
    const tools = newProvider().build();
    await tools.computer_request_app_permission.execute!({ appName: 'Finder', grant: 'session' }, undefined);
    const result = await tools.computer_open_app.execute!({ name: 'Finder' }, undefined);

    expect(result).toEqual({ action: 'open_app', app: 'Finder' });
  }, 15_000);

  it('computer_open_app surfaces a real error for a non-existent app', async () => {
    const tools = newProvider().build();
    await tools.computer_request_app_permission.execute!({ appName: 'Definitely Not A Real App 12345', grant: 'session' }, undefined);
    await expect(tools.computer_open_app.execute!({ name: 'Definitely Not A Real App 12345' }, undefined)).rejects.toThrow();
  }, 15_000);

  it('computer_list_windows runs a real AppleScript via osascript and returns raw output', async () => {
    const tools = newProvider().build();
    const result = (await tools.computer_list_windows.execute!({}, undefined)) as { action: string; raw: string };

    expect(result.action).toBe('list_windows');
    expect(typeof result.raw).toBe('string');
  }, 15_000);

  it('computer_get_accessibility_tree returns a real tree for the frontmost app without throwing', async () => {
    const tools = newProvider().build();
    const result = (await tools.computer_get_accessibility_tree.execute!({ maxDepth: 1 }, undefined)) as {
      action: string;
      app: string;
      tree?: string;
      error?: string;
    };

    expect(result.action).toBe('get_accessibility_tree');
    expect(result.app).toBe('frontmost');
    // Depending on Accessibility permissions in the environment this either
    // succeeds with a real tree, or fails gracefully with a structured error —
    // either way it must never throw (verified by not needing a try/catch here).
    expect(result.tree !== undefined || result.error !== undefined).toBe(true);
  }, 15_000);

  it('computer_get_accessibility_tree targets a named app when provided', async () => {
    const tools = newProvider().build();
    const result = (await tools.computer_get_accessibility_tree.execute!({ appName: 'Finder', maxDepth: 1 }, undefined)) as {
      action: string;
      app: string;
    };

    expect(result.action).toBe('get_accessibility_tree');
    expect(result.app).toBe('Finder');
  }, 15_000);
});

describe('computer_list_windows transient process enumeration', () => {
  it('retries a stale System Events process index once', async () => {
    const provider = new ComputerUseToolsProvider();
    const execute = mock(async () => ({ stdout: 'appName:Finder, windows:{}' }));
    execute.mockRejectedValueOnce(new Error('System Events: invalid index (-1719)'));
    Object.defineProperty(provider, 'execAsync', { value: execute });
    const result = await provider.build().computer_list_windows.execute!({}, undefined);
    expect(result).toEqual({ action: 'list_windows', raw: 'appName:Finder, windows:{}' });
    expect(execute).toHaveBeenCalledTimes(2);
  });
  it('surfaces a persistent stale-index failure after one retry', async () => {
    const provider = new ComputerUseToolsProvider();
    const execute = mock(async () => {
      throw new Error('System Events: invalid index (-1719)');
    });
    Object.defineProperty(provider, 'execAsync', { value: execute });
    await expect(provider.build().computer_list_windows.execute!({}, undefined)).rejects.toThrow('(-1719)');
    expect(execute).toHaveBeenCalledTimes(2);
  });
  it('does not retry or hide an automation permission error', async () => {
    const provider = new ComputerUseToolsProvider();
    const execute = mock(async () => {
      throw new Error('Not authorized to send Apple events (-1743)');
    });
    Object.defineProperty(provider, 'execAsync', { value: execute });
    await expect(provider.build().computer_list_windows.execute!({}, undefined)).rejects.toThrow('(-1743)');
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
