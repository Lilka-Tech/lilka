import { describe, expect, it, mock } from 'bun:test';
import { InputService } from '@/server/lilka/tools/outbound/tools/system/computer-use/input/input.service';
import type { AccessibilityProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/accessibility.provider';
import { resolveElementToPoint } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/accessibility.provider';
import { parseAxLines } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/mac-accessibility.provider';
import { PerceptionService } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/perception.service';
import { isActionableRole, normalizeRole } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/role-normalization';
import { buildPowerShellScript } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/windows-accessibility.provider';
import { detectPlatform, isPlatformSupported } from '@/server/lilka/tools/outbound/tools/system/computer-use/platform';
import { ComputerUseServiceFactory } from '@/server/lilka/tools/outbound/tools/system/computer-use/service.factory';

const FS = '\u001f';

describe('computer-use platform detection', () => {
  it('maps node platforms to computer-use platforms', () => {
    expect(detectPlatform('darwin')).toBe('macos');
    expect(detectPlatform('win32')).toBe('windows');
    expect(detectPlatform('linux')).toBe('unsupported');
  });

  it('reports support status', () => {
    expect(isPlatformSupported('darwin')).toBe(true);
    expect(isPlatformSupported('win32')).toBe(true);
    expect(isPlatformSupported('linux')).toBe(false);
  });
});

describe('role normalization', () => {
  it('strips AX/ControlType prefixes and applies aliases', () => {
    expect(normalizeRole('AXButton')).toBe('button');
    expect(normalizeRole('ControlType.Button')).toBe('button');
    expect(normalizeRole('AXStaticText')).toBe('text');
    expect(normalizeRole('edit')).toBe('textfield');
    expect(normalizeRole(undefined)).toBe('unknown');
  });

  it('classifies actionable roles', () => {
    expect(isActionableRole('button')).toBe(true);
    expect(isActionableRole('link')).toBe(true);
    expect(isActionableRole('textfield')).toBe(true);
    expect(isActionableRole('group')).toBe(false);
    expect(isActionableRole('text')).toBe(false);
  });
});

describe('parseAxLines', () => {
  const line = (depth: number, role: string, name: string, value: string, x: number, y: number, w: number, h: number) =>
    [depth, role, name, value, x, y, w, h].join(FS);

  it('reconstructs a nested tree from depth-prefixed lines', () => {
    const stdout = [
      line(0, 'AXWindow', 'Main', '', 0, 0, 800, 600),
      line(1, 'AXButton', 'Save', '', 10, 20, 100, 30),
      line(1, 'AXGroup', '', '', 0, 100, 800, 500),
      line(2, 'AXStaticText', 'Hello', 'Hello', 5, 105, 200, 20),
    ].join('\n');

    const tree = parseAxLines(stdout);
    expect(tree).not.toBeNull();
    expect(tree?.role).toBe('window');
    expect(tree?.children?.length).toBe(2);
    const [button, group] = tree!.children!;
    expect(button.role).toBe('button');
    expect(button.actionable).toBe(true);
    expect(button.bounds).toEqual({ x: 10, y: 20, width: 100, height: 30 });
    expect(group.role).toBe('group');
    expect(group.children?.[0].role).toBe('text');
    expect(group.children?.[0].name).toBe('Hello');
  });

  it('returns null for empty output', () => {
    expect(parseAxLines('')).toBeNull();
    expect(parseAxLines('\n  \n')).toBeNull();
  });

  it('skips malformed lines without crashing', () => {
    const stdout = ['garbage', line(0, 'AXWindow', 'W', '', 0, 0, 10, 10)].join('\n');
    const tree = parseAxLines(stdout);
    expect(tree?.role).toBe('window');
  });
});

describe('resolveElementToPoint', () => {
  const tree = {
    role: 'window',
    actionable: false,
    children: [
      { role: 'button', name: 'Save', actionable: true, bounds: { x: 10, y: 20, width: 100, height: 40 } },
      { role: 'button', name: 'Cancel Save', actionable: true, bounds: { x: 200, y: 20, width: 100, height: 40 } },
      { role: 'text', name: 'Save your work', actionable: false, bounds: { x: 0, y: 100, width: 300, height: 20 } },
    ],
  };

  it('prefers exact actionable matches and returns the center point', () => {
    const result = resolveElementToPoint(tree, 'Save');
    expect(result).not.toBeNull();
    expect(result?.node.name).toBe('Save');
    expect(result).toMatchObject({ x: 60, y: 40 });
  });

  it('returns null when nothing matches', () => {
    expect(resolveElementToPoint(tree, 'Nonexistent')).toBeNull();
  });

  it('returns null for empty query', () => {
    expect(resolveElementToPoint(tree, '  ')).toBeNull();
  });
});

describe('buildPowerShellScript (Windows UIA command)', () => {
  it('targets the foreground window when no app name is given', () => {
    const script = buildPowerShellScript(undefined, 4);
    expect(script).toContain('GetForegroundWindow');
    expect(script).toContain('$maxD = 4');
    expect(script).toContain('UIAutomationClient');
  });

  it('targets a named process main window and escapes quotes', () => {
    const script = buildPowerShellScript("Note'pad", 3);
    expect(script).toContain('MainWindowHandle');
    expect(script).toContain("Note''pad");
  });
});

describe('PerceptionService', () => {
  const provider: AccessibilityProvider = {
    getTree: async (app) => ({ ok: true, source: 'ax', app: app ?? 'frontmost', tree: { role: 'window', actionable: false } }),
  };

  it('delegates accessibility tree to the provider', async () => {
    const execFile = mock(async () => ({ stdout: '', stderr: '' }));
    const perception = new PerceptionService('macos', execFile, provider);
    const result = await perception.getAccessibilityTree('Finder', 3);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.app).toBe('Finder');
  });

  it('uses screencapture on macOS', async () => {
    // Screenshot needs a real PNG on disk; assert the command choice instead of file output.
    const execFile = mock(async () => ({ stdout: '', stderr: '' }));
    const perception = new PerceptionService('macos', execFile, provider);
    await perception.screenshot().catch(() => {}); // no PNG produced by the mock; we only assert the command
    expect(execFile).toHaveBeenCalledWith('screencapture', expect.arrayContaining(['-x', '-t', 'png']));
  });

  it('uses powershell on Windows', async () => {
    const execFile = mock(async () => ({ stdout: '', stderr: '' }));
    const perception = new PerceptionService('windows', execFile, provider);
    await perception.screenshot().catch(() => {});
    expect(execFile).toHaveBeenCalledWith('powershell.exe', expect.arrayContaining(['-NoProfile', '-NonInteractive', '-Command']));
  });

  it('throws on unsupported platforms', async () => {
    const execFile = mock(async () => ({ stdout: '', stderr: '' }));
    const perception = new PerceptionService('unsupported', execFile, provider);
    await expect(perception.screenshot()).rejects.toThrow(/not supported/i);
  });
});

describe('InputService', () => {
  const makeRobot = () => ({
    moveMouse: mock((_x: number, _y: number) => {}),
    mouseClick: mock((_b?: string) => {}),
    mouseToggle: mock((_d: 'down' | 'up') => {}),
    typeString: mock((_t: string) => {}),
    keyTap: mock((_k: string, _m?: string[]) => {}),
  });

  it('animates the overlay to the target before clicking', async () => {
    const robot = makeRobot();
    const animatePathTo = mock(async (_x: number, _y: number) => {});
    const input = new InputService(robot, { animatePathTo });
    await input.click({ x: 5, y: 6, button: 'left', clickCount: 2 });
    expect(animatePathTo).toHaveBeenCalledWith(5, 6);
    expect(robot.moveMouse).toHaveBeenCalledWith(5, 6);
    expect(robot.mouseClick).toHaveBeenCalledTimes(2);
  });

  it('works without an overlay sink', async () => {
    const robot = makeRobot();
    const input = new InputService(robot);
    await input.move(1, 2);
    expect(robot.moveMouse).toHaveBeenCalledWith(1, 2);
  });

  it('drag animates to both endpoints', async () => {
    const robot = makeRobot();
    const animatePathTo = mock(async (_x: number, _y: number) => {});
    const input = new InputService(robot, { animatePathTo });
    await input.drag({ startX: 0, startY: 0, endX: 100, endY: 100 });
    expect(animatePathTo).toHaveBeenNthCalledWith(1, 0, 0);
    expect(animatePathTo).toHaveBeenNthCalledWith(2, 100, 100);
    expect(robot.mouseToggle).toHaveBeenNthCalledWith(1, 'down');
    expect(robot.mouseToggle).toHaveBeenNthCalledWith(2, 'up');
  });
});

describe('ComputerUseServiceFactory', () => {
  it('selects the Windows accessibility provider on win32', () => {
    const factory = new ComputerUseServiceFactory('windows', {
      execAsync: async () => ({ stdout: '', stderr: '' }),
      execFileAsync: async () => ({ stdout: '', stderr: '' }),
      robot: {
        moveMouse: () => {},
        mouseClick: () => {},
        mouseToggle: () => {},
        typeString: () => {},
        keyTap: () => {},
      },
    });
    const provider = factory.createAccessibilityProvider();
    expect(provider.constructor.name).toBe('WindowsAccessibilityProvider');
    expect(factory.resolvedPlatform).toBe('windows');
  });

  it('selects the macOS accessibility provider on darwin', () => {
    const factory = new ComputerUseServiceFactory('macos', {
      execAsync: async () => ({ stdout: '', stderr: '' }),
      execFileAsync: async () => ({ stdout: '', stderr: '' }),
    });
    const provider = factory.createAccessibilityProvider();
    expect(provider.constructor.name).toBe('MacAccessibilityProvider');
  });
});
