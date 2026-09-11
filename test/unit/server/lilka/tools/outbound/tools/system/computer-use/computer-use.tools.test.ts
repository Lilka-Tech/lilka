import { beforeEach, describe, expect, it, mock } from 'bun:test';

// computer_click/move/drag/type/key genuinely control the real mouse/keyboard via
// @jitsi/robotjs. None of that should run for real inside an automated test (it
// would move the developer's mouse and type into whatever window has focus), so
// robotjs is mocked here. Shell-backed tools (open -a, osascript) are stubbed
// via execAsync so the suite stays hermetic on every host OS (CI runs on Linux).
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
const AX_FIELD = '\u001f';
const SAMPLE_AX_STDOUT = `LILKA_AX_V2\n0${AX_FIELD}AXWindow${AX_FIELD}Main${AX_FIELD}${AX_FIELD}0${AX_FIELD}0${AX_FIELD}100${AX_FIELD}100\n`;

const newShellProvider = (execAsync: (...args: unknown[]) => Promise<{ stdout: string; stderr: string }>) => {
  const provider = newProvider();
  Object.defineProperty(provider, 'execAsync', { value: execAsync });
  return provider;
};
const newAccessibilityProvider = (execAsync: (...args: unknown[]) => Promise<{ stdout: string; stderr: string }>) =>
  new ComputerUseToolsProvider(new ComputerUseServiceFactory('macos', { loadNative: () => null, execAsync }));
// (Kept separate from newProvider so mouse tests stub only resolveFrontmostApp.)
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

describe('ComputerUseToolsProvider — shell-backed tools', () => {
  it('computer_open_app runs open -a for the requested app on macOS', async () => {
    const execAsync = mock(async (command: string) => {
      expect(command).toBe('open -a "Calculator"');
      return { stdout: '', stderr: '' };
    });
    const tools = newShellProvider(execAsync).build();
    await tools.computer_request_app_permission.execute!({ appName: 'Calculator', grant: 'session' }, undefined);
    const result = await tools.computer_open_app.execute!({ name: 'Calculator' }, undefined);

    expect(result).toEqual({ action: 'open_app', app: 'Calculator' });
    expect(execAsync).toHaveBeenCalledTimes(1);
  });

  it('computer_open_app surfaces exec errors for a non-existent app', async () => {
    const execAsync = mock(async () => {
      throw new Error('Unable to find application named "Definitely Not A Real App 12345"');
    });
    const tools = newShellProvider(execAsync).build();
    await tools.computer_request_app_permission.execute!({ appName: 'Definitely Not A Real App 12345', grant: 'session' }, undefined);
    await expect(tools.computer_open_app.execute!({ name: 'Definitely Not A Real App 12345' }, undefined)).rejects.toThrow(
      'Definitely Not A Real App 12345',
    );
    expect(execAsync).toHaveBeenCalledTimes(1);
  });

  it('computer_list_windows runs AppleScript via osascript and returns raw output', async () => {
    const execAsync = mock(async (command: string) => {
      expect(command).toStartWith('osascript');
      expect(command).toContain('System Events');
      return { stdout: 'appName:SampleApp, windows:{Window 1}', stderr: '' };
    });
    const tools = newShellProvider(execAsync).build();
    const result = (await tools.computer_list_windows.execute!({}, undefined)) as { action: string; raw: string };

    expect(result).toEqual({ action: 'list_windows', raw: 'appName:SampleApp, windows:{Window 1}' });
    expect(execAsync).toHaveBeenCalledTimes(1);
  });

  it('computer_get_accessibility_tree returns a tree for the frontmost app without throwing', async () => {
    const execAsync = mock(async (command: string) => {
      expect(command).toStartWith('osascript');
      expect(command).toContain('frontmost is true');
      return { stdout: SAMPLE_AX_STDOUT, stderr: '' };
    });
    const tools = newAccessibilityProvider(execAsync).build();
    const result = (await tools.computer_get_accessibility_tree.execute!({ maxDepth: 1 }, undefined)) as {
      action: string;
      app: string;
      tree?: unknown;
      error?: string;
    };

    expect(result.action).toBe('get_accessibility_tree');
    expect(result.app).toBe('frontmost');
    expect(result.tree).toBeDefined();
    expect(result.error).toBeUndefined();
    expect(execAsync).toHaveBeenCalledTimes(1);
  });

  it('computer_get_accessibility_tree targets a named app when provided', async () => {
    const execAsync = mock(async (command: string) => {
      expect(command).toContain('application process "Calculator"');
      return { stdout: SAMPLE_AX_STDOUT, stderr: '' };
    });
    const tools = newAccessibilityProvider(execAsync).build();
    const result = (await tools.computer_get_accessibility_tree.execute!({ appName: 'Calculator', maxDepth: 1 }, undefined)) as {
      action: string;
      app: string;
      tree?: unknown;
    };

    expect(result.action).toBe('get_accessibility_tree');
    expect(result.app).toBe('Calculator');
    expect(result.tree).toBeDefined();
    expect(execAsync).toHaveBeenCalledTimes(1);
  });
});

describe('computer_list_windows transient process enumeration', () => {
  it('retries a stale System Events process index once', async () => {
    const provider = new ComputerUseToolsProvider();
    const execute = mock(async () => ({ stdout: 'appName:SampleApp, windows:{}' }));
    execute.mockRejectedValueOnce(new Error('System Events: invalid index (-1719)'));
    Object.defineProperty(provider, 'execAsync', { value: execute });
    const result = await provider.build().computer_list_windows.execute!({}, undefined);
    expect(result).toEqual({ action: 'list_windows', raw: 'appName:SampleApp, windows:{}' });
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
