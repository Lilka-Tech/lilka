import { describe, expect, it } from 'bun:test';
import {
  type ComputerUseNative,
  computerUseNativeCandidates,
  loadComputerUseNative,
} from '@/server/lilka/tools/outbound/tools/system/computer-use/native/mac-input.loader';

describe('computerUseNativeCandidates', () => {
  it('prefers the packaged runtime path, then bin-relative, then source output', () => {
    const candidates = computerUseNativeCandidates('/app/runtime/bin/bun', '/src/.../native', '/app/runtime/resources');
    expect(candidates[0]).toBe('/app/runtime/resources/runtime/native/computer-use.node');
    expect(candidates[1]).toBe('/app/runtime/native/computer-use.node');
    expect(candidates[2].endsWith('output/native/computer-use/computer-use.node')).toBe(true);
  });

  it('omits the packaged path when no resourcesPath is given', () => {
    const candidates = computerUseNativeCandidates('/x/bin/bun', '/mod');
    expect(candidates.length).toBe(2);
    expect(candidates.some((c) => c.includes('resources'))).toBe(false);
  });
});

describe('loadComputerUseNative', () => {
  const fakeNative: ComputerUseNative = { ping: () => 'lilka-computer-use v0.1.0', isAvailable: () => true };

  it('loads and returns the addon when present and available', () => {
    const native = loadComputerUseNative({
      candidates: ['/fake/computer-use.node'],
      exists: (p) => p === '/fake/computer-use.node',
      requireFn: () => fakeNative,
    });
    expect(native).not.toBeNull();
    expect(native?.ping()).toContain('lilka-computer-use');
  });

  it('returns null when no candidate exists (addon missing)', () => {
    const native = loadComputerUseNative({
      candidates: ['/none/computer-use.node'],
      exists: () => false,
      requireFn: () => fakeNative,
    });
    expect(native).toBeNull();
  });

  it('returns null when require throws (wrong arch / unsigned / bad symbol)', () => {
    const native = loadComputerUseNative({
      candidates: ['/fake/computer-use.node'],
      exists: () => true,
      requireFn: () => {
        throw new Error('dlopen failed');
      },
    });
    expect(native).toBeNull();
  });

  it('returns null when the addon reports itself unavailable (non-macOS build)', () => {
    const native = loadComputerUseNative({
      candidates: ['/fake/computer-use.node'],
      exists: () => true,
      requireFn: () => ({ ping: () => 'x', isAvailable: () => false }),
    });
    expect(native).toBeNull();
  });

  it('returns null when the loaded module is missing required functions', () => {
    const native = loadComputerUseNative({
      candidates: ['/fake/computer-use.node'],
      exists: () => true,
      requireFn: () => ({ somethingElse: true }),
    });
    expect(native).toBeNull();
  });
});
