import { describe, expect, it, mock } from 'bun:test';
import { ComputerUseToolsProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools';
import type { ComputerUseNative } from '@/server/lilka/tools/outbound/tools/system/computer-use/native/mac-input.loader';
import { ComputerUseServiceFactory } from '@/server/lilka/tools/outbound/tools/system/computer-use/service.factory';

const robot = {
  moveMouse: mock(() => {}),
  mouseClick: mock(() => {}),
  mouseToggle: mock(() => {}),
  typeString: mock(() => {}),
  keyTap: mock(() => {}),
};

const nativeWith = (overrides: Partial<ComputerUseNative>): ComputerUseNative => ({
  ping: () => 'x',
  isAvailable: () => true,
  postClickToPid: mock(() => {}),
  postMoveToPid: mock(() => {}),
  postDragToPid: mock(() => {}),
  postKeyToPid: mock(() => {}),
  postTextToPid: mock(() => {}),
  mappedKeyNames: () => [],
  axIsTrusted: () => true,
  getAxElements: () => '{"snapshotId":1,"elements":[]}',
  axPerformAction: mock(() => {}),
  axSetValue: mock(() => {}),
  releaseSnapshot: mock(() => {}),
  axSnapshotCount: () => 0,
  ...overrides,
});

const provider = (native: ComputerUseNative, resolvePid: (a: string | undefined) => number | null) =>
  new ComputerUseToolsProvider(new ComputerUseServiceFactory('macos', { robot, loadNative: () => native, resolvePid }));

describe('ComputerUseToolsProvider targeted-macos mode reporting', () => {
  it('reports background-cg when clicking a coordinate-safe app with the addon', async () => {
    const postClickToPid = mock(() => {});
    const tools = provider(nativeWith({ postClickToPid }), () => 4321).build();
    const result = (await tools.computer_click.execute!({ x: 5, y: 6, appName: 'Calculator' }, undefined)) as { mode: string };
    expect(result.mode).toBe('background-cg');
    expect(postClickToPid).toHaveBeenCalledWith(4321, 5, 6, 'left', 1);
  });

  it('reports background-ax when clicking with an AX snapshot/element target', async () => {
    const axPerformAction = mock(() => {});
    const tools = provider(nativeWith({ axPerformAction }), () => 1).build();
    const result = (await tools.computer_click.execute!({ x: 0, y: 0, appName: 'Notes', snapshotId: 3, elementId: 7 }, undefined)) as { mode: string };
    expect(result.mode).toBe('background-ax');
    expect(axPerformAction).toHaveBeenCalledWith(3, 7, 'AXPress');
  });

  it('reports foreground-fallback for a coordinate-unsafe app (Electron)', async () => {
    const tools = provider(nativeWith({}), () => 999).build();
    const result = (await tools.computer_click.execute!({ x: 1, y: 1, appName: 'Slack' }, undefined)) as { mode: string; detail?: string };
    expect(result.mode).toBe('foreground-fallback');
    expect(result.detail).toContain('slack');
  });

  it('blocks targeted actuation of a deny-listed app (terminal) before touching input', async () => {
    const postClickToPid = mock(() => {});
    const tools = provider(nativeWith({ postClickToPid }), () => 5).build();
    const result = (await tools.computer_click.execute!({ x: 1, y: 1, appName: 'Terminal' }, undefined)) as { blocked?: boolean; error?: string };
    expect(result.blocked).toBe(true);
    expect(result.error).toContain('not allowed');
    expect(postClickToPid).not.toHaveBeenCalled();
  });

  it('blocks an anonymous (no appName) click when the FRONTMOST app is deny-listed (bypass closed)', async () => {
    const postClickToPid = mock(() => {});
    const p = provider(nativeWith({ postClickToPid }), () => 5);
    // Frontmost resolves to a terminal — the coordinate click would land there.
    Object.defineProperty(p, 'execAsync', { value: async () => ({ stdout: 'iTerm2', stderr: '' }) });
    const result = (await p.build().computer_click.execute!({ x: 1, y: 1 }, undefined)) as { blocked?: boolean; error?: string };
    expect(result.blocked).toBe(true);
    expect(result.error).toContain('frontmost');
    expect(postClickToPid).not.toHaveBeenCalled();
  });

  it('allows an anonymous click when the frontmost app is not deny-listed', async () => {
    const p = provider(nativeWith({}), () => 5);
    Object.defineProperty(p, 'execAsync', { value: async () => ({ stdout: 'TextEdit', stderr: '' }) });
    const result = (await p.build().computer_click.execute!({ x: 1, y: 1 }, undefined)) as { blocked?: boolean; mode?: string };
    expect(result.blocked).toBeUndefined();
  });
});
