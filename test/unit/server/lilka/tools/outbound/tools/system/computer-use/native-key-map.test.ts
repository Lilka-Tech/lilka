import { describe, expect, it } from 'bun:test';
import { loadComputerUseNative } from '@/server/lilka/tools/outbound/tools/system/computer-use/native/mac-input.loader';

// Keys the computer_key tool advertises to the model (see computer-use.tools.ts).
// The native CGEventPostToPid keyboard path must map every one of them, or the
// targeted-macos strategy would have to fall back for common shortcuts.
const ADVERTISED_KEYS = [
  ...'abcdefghijklmnopqrstuvwxyz'.split(''),
  ...'0123456789'.split(''),
  'enter',
  'tab',
  'escape',
  'space',
  'backspace',
  'delete',
  'up',
  'down',
  'left',
  'right',
  'home',
  'end',
  'pageup',
  'pagedown',
  ...Array.from({ length: 12 }, (_, i) => `f${i + 1}`),
];

describe('native key mapping coverage', () => {
  const native = loadComputerUseNative();

  it.skipIf(!native)('the native addon maps every key the computer_key tool advertises', () => {
    const mapped = new Set(native!.mappedKeyNames());
    const missing = ADVERTISED_KEYS.filter((k) => !mapped.has(k));
    expect(missing).toEqual([]);
  });

  it('the advertised key list itself is well-formed (guards the expectation on non-macOS CI)', () => {
    // 26 letters + 10 digits + 14 named + 12 function keys.
    expect(ADVERTISED_KEYS.length).toBe(26 + 10 + 14 + 12);
    expect(new Set(ADVERTISED_KEYS).size).toBe(ADVERTISED_KEYS.length);
  });
});
