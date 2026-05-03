import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import fc from 'fast-check';

/**
 * Property 1: Sidebar view persistence round-trip
 *
 * **Validates: Requirements 7.1**
 *
 * For any valid `SidebarView` value (`'conversations' | 'projects' | 'agencies' | 'agents'`),
 * writing it to sessionStorage via `writeStoredSidebarView` and reading it back via
 * `readStoredSidebarView` should return the same value.
 */

// ---------------------------------------------------------------------------
// sessionStorage polyfill for bun test environment
// ---------------------------------------------------------------------------

function createSessionStorageMock(): Storage {
  let store: Record<string, string> = {};
  return {
    getItem(key: string) {
      return store[key] ?? null;
    },
    setItem(key: string, value: string) {
      store[key] = String(value);
    },
    removeItem(key: string) {
      delete store[key];
    },
    clear() {
      store = {};
    },
    get length() {
      return Object.keys(store).length;
    },
    key(index: number) {
      return Object.keys(store)[index] ?? null;
    },
  };
}

const originalSessionStorage = (globalThis as Record<string, unknown>).sessionStorage;
(globalThis as Record<string, unknown>).sessionStorage = createSessionStorageMock();

import type { SidebarView } from '@/client/lilka/components/molecules/SidebarViewToggle';
// Import AFTER sessionStorage is available on globalThis
import { readStoredSidebarView, writeStoredSidebarView } from '@/client/lilka/features/chat/chatPageStorage';

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Generates a random valid SidebarView value. */
const sidebarViewArb: fc.Arbitrary<SidebarView> = fc.oneof(
  fc.constant('conversations' as const),
  fc.constant('projects' as const),
  fc.constant('agencies' as const),
  fc.constant('agents' as const),
);

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 1: Sidebar view persistence round-trip', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterAll(() => {
    if (originalSessionStorage !== undefined) {
      (globalThis as Record<string, unknown>).sessionStorage = originalSessionStorage;
    }
  });

  it('writing a SidebarView to sessionStorage and reading it back returns the same value', () => {
    fc.assert(
      fc.property(sidebarViewArb, (view) => {
        writeStoredSidebarView(view);
        const result = readStoredSidebarView();
        expect(result).toBe(view);
      }),
      { numRuns: 100 },
    );
  });

  it('readStoredSidebarView returns "conversations" when sessionStorage is empty', () => {
    const result = readStoredSidebarView();
    expect(result).toBe('conversations');
  });

  it('readStoredSidebarView returns "conversations" for any invalid stored value', () => {
    const invalidValueArb = fc
      .string({ minLength: 1, maxLength: 50 })
      .filter((s) => s !== 'conversations' && s !== 'projects' && s !== 'agencies' && s !== 'agents');

    fc.assert(
      fc.property(invalidValueArb, (invalidValue) => {
        sessionStorage.setItem('lilka:chat:sidebarView', invalidValue);
        const result = readStoredSidebarView();
        expect(result).toBe('conversations');
      }),
      { numRuns: 100 },
    );
  });

  it('the last written value is always the one read back, regardless of write sequence', () => {
    fc.assert(
      fc.property(fc.array(sidebarViewArb, { minLength: 1, maxLength: 20 }), (views) => {
        for (const view of views) {
          writeStoredSidebarView(view);
        }
        const lastView = views[views.length - 1];
        const result = readStoredSidebarView();
        expect(result).toBe(lastView);
      }),
      { numRuns: 100 },
    );
  });
});
