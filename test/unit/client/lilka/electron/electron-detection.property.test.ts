import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import { getElectronAPI, getPlatform, isElectron } from '@/client/lilka/lib/electron';
import type { ElectronAPI } from '@/client/lilka/types/electron';

/**
 * Property 1: Detecção de ambiente Electron é robusta
 *
 * **Validates: Requirements 8.1, 8.2, 8.3**
 *
 * For any state of `window.electronAPI` — including undefined, null,
 * partial objects, objects with wrong isElectron values, and valid objects —
 * the detection functions must behave correctly.
 */

const VALID_PLATFORMS: NodeJS.Platform[] = ['aix', 'android', 'darwin', 'freebsd', 'haiku', 'linux', 'openbsd', 'sunos', 'win32', 'cygwin', 'netbsd'];

/** Arbitrary that generates valid ElectronAPI objects */
const validElectronAPI = fc.record({
  platform: fc.constantFrom(...VALID_PLATFORMS),
  appVersion: fc.stringMatching(/^\d+\.\d+\.\d+$/),
  isElectron: fc.constant(true as const),
});

/** Arbitrary that generates partial objects missing isElectron */
const partialWithoutIsElectron = fc.record({
  platform: fc.constantFrom(...VALID_PLATFORMS),
  appVersion: fc.stringMatching(/^\d+\.\d+\.\d+$/),
});

/** Arbitrary that generates objects with wrong isElectron values */
const wrongIsElectron = fc.record({
  platform: fc.constantFrom(...VALID_PLATFORMS),
  appVersion: fc.stringMatching(/^\d+\.\d+\.\d+$/),
  isElectron: fc.oneof(fc.constant(false), fc.constant(null), fc.constant(undefined), fc.constant(0), fc.constant(1), fc.constant('true'), fc.constant('yes')),
});

/**
 * Arbitrary that generates all possible states of window.electronAPI:
 * undefined, null, partial objects, wrong isElectron, and valid objects
 */
const arbitraryElectronAPIState = fc.oneof(fc.constant(undefined), fc.constant(null), partialWithoutIsElectron, wrongIsElectron, validElectronAPI);

describe('Property 1: Detecção de ambiente Electron é robusta', () => {
  const originalElectronAPI = globalThis.window?.electronAPI;

  beforeEach(() => {
    if (typeof globalThis.window === 'undefined') {
      (globalThis as Record<string, unknown>).window = {};
    }
  });

  afterEach(() => {
    if (originalElectronAPI !== undefined) {
      window.electronAPI = originalElectronAPI;
    } else {
      delete (window as unknown as Record<string, unknown>).electronAPI;
    }
  });

  it('isElectron() returns true iff window.electronAPI.isElectron === true', () => {
    fc.assert(
      fc.property(arbitraryElectronAPIState, (apiState) => {
        // Set up window.electronAPI to the generated state
        if (apiState === undefined) {
          delete (window as unknown as Record<string, unknown>).electronAPI;
        } else {
          (window as unknown as Record<string, unknown>).electronAPI = apiState;
        }

        const result = isElectron();

        // isElectron() should return true iff electronAPI.isElectron === true
        const expected =
          apiState != null && typeof apiState === 'object' && 'isElectron' in apiState && (apiState as Record<string, unknown>).isElectron === true;

        expect(result).toBe(expected);
      }),
      { numRuns: 100 },
    );
  });

  it('getElectronAPI() returns null when electronAPI is absent, correct value otherwise', () => {
    fc.assert(
      fc.property(arbitraryElectronAPIState, (apiState) => {
        if (apiState === undefined) {
          delete (window as unknown as Record<string, unknown>).electronAPI;
        } else {
          (window as unknown as Record<string, unknown>).electronAPI = apiState;
        }

        const result = getElectronAPI();

        if (apiState == null) {
          // undefined or null → should return null
          expect(result).toBeNull();
        } else {
          // Any non-nullish value assigned to window.electronAPI → returned as-is
          // biome-ignore lint: test assertion needs flexible typing for property-based test
          expect(result).toEqual(apiState as ElectronAPI | null);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('getPlatform() returns null when electronAPI is absent, correct platform otherwise', () => {
    fc.assert(
      fc.property(arbitraryElectronAPIState, (apiState) => {
        if (apiState === undefined) {
          delete (window as unknown as Record<string, unknown>).electronAPI;
        } else {
          (window as unknown as Record<string, unknown>).electronAPI = apiState;
        }

        const result = getPlatform();

        if (apiState == null) {
          // undefined or null → should return null
          expect(result).toBeNull();
        } else if (typeof apiState === 'object' && 'platform' in apiState) {
          // Has platform property → should return it
          expect(result).toBe((apiState as Record<string, unknown>).platform as NodeJS.Platform | null);
        } else {
          // Object without platform → should return undefined (via optional chaining)
          expect(result).toBeUndefined();
        }
      }),
      { numRuns: 100 },
    );
  });
});
