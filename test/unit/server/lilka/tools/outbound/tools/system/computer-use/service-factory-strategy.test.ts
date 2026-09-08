import { describe, expect, it } from 'bun:test';
import type { ComputerUseNative } from '@/server/lilka/tools/outbound/tools/system/computer-use/native/mac-input.loader';
import { ComputerUseServiceFactory } from '@/server/lilka/tools/outbound/tools/system/computer-use/service.factory';

const robot = {
  moveMouse: () => {},
  mouseClick: () => {},
  mouseToggle: () => {},
  typeString: () => {},
  keyTap: () => {},
};

const fakeNative = (): ComputerUseNative => ({
  ping: () => 'x',
  isAvailable: () => true,
  postClickToPid: () => {},
  postMoveToPid: () => {},
  postDragToPid: () => {},
  postKeyToPid: () => {},
  postTextToPid: () => {},
  mappedKeyNames: () => [],
  axIsTrusted: () => true,
  getAxElements: () => '{"snapshotId":1,"elements":[]}',
  axPerformAction: () => {},
  axSetValue: () => {},
  releaseSnapshot: () => {},
  axSnapshotCount: () => 0,
});

describe('ComputerUseServiceFactory input strategy selection', () => {
  it('selects TargetedMacStrategy on macOS when the native addon loads', () => {
    const factory = new ComputerUseServiceFactory('macos', { robot, loadNative: () => fakeNative(), resolvePid: () => 1 });
    expect(factory.inputCapability).toBe('targeted-macos');
    expect(factory.createInputStrategy().constructor.name).toBe('TargetedMacStrategy');
    expect(factory.getNativeAddon()).not.toBeNull();
  });

  it('falls back to GlobalRobotStrategy on macOS when the addon is missing', () => {
    const factory = new ComputerUseServiceFactory('macos', { robot, loadNative: () => null });
    expect(factory.inputCapability).toBe('global');
    expect(factory.createInputStrategy().constructor.name).toBe('GlobalRobotStrategy');
    expect(factory.getNativeAddon()).toBeNull();
  });

  it('always uses GlobalRobotStrategy on Windows (never loads the addon)', () => {
    let loadCalled = false;
    const factory = new ComputerUseServiceFactory('windows', {
      robot,
      loadNative: () => {
        loadCalled = true;
        return fakeNative();
      },
    });
    expect(factory.inputCapability).toBe('global');
    expect(factory.createInputStrategy().constructor.name).toBe('GlobalRobotStrategy');
    expect(loadCalled).toBe(false);
  });
});
