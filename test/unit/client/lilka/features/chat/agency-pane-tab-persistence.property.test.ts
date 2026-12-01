import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import fc from 'fast-check';

/**
 * Property 2: Agency pane tab persistence round-trip
 *
 * **Validates: Requirements 1.5**
 *
 * For any valid `AgencyPaneTab` value and any agency ID,
 * writing the tab to session storage via `writeStoredPaneTab` and reading it back
 * via `readStoredPaneTab` should return the same value.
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

import { Window } from 'happy-dom';
import type { AgencyPaneTab } from '@/client/lilka/features/chat/components/AgencyKanbanPane';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  HTMLElement: browser.HTMLElement,
  Node: browser.Node,
});
// Import AFTER sessionStorage and DOM globals are available on globalThis.
const { readStoredPaneTab, writeStoredPaneTab } = await import('@/client/lilka/features/chat/components/AgencyKanbanPane');

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Generates a random valid AgencyPaneTab value. */
const agencyPaneTabArb: fc.Arbitrary<AgencyPaneTab> = fc.constantFrom('kanban', 'flow', 'task', 'config');

/** Generates a random agency ID (non-empty string). */
const agencyIdArb = fc.string({ minLength: 1, maxLength: 50 });

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 2: Agency pane tab persistence round-trip', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterAll(() => {
    if (originalSessionStorage !== undefined) {
      (globalThis as Record<string, unknown>).sessionStorage = originalSessionStorage;
    }
  });

  it('writing an AgencyPaneTab to sessionStorage and reading it back returns the same value', () => {
    fc.assert(
      fc.property(agencyIdArb, agencyPaneTabArb, (agencyId, tab) => {
        writeStoredPaneTab(agencyId, tab);
        const result = readStoredPaneTab(agencyId);
        expect(result).toBe(tab);
      }),
      { numRuns: 100 },
    );
  });

  it('readStoredPaneTab returns "kanban" when sessionStorage has no entry for the agency', () => {
    fc.assert(
      fc.property(agencyIdArb, (agencyId) => {
        const result = readStoredPaneTab(agencyId);
        expect(result).toBe('kanban');
      }),
      { numRuns: 100 },
    );
  });

  it('readStoredPaneTab returns "kanban" for any invalid stored value', () => {
    const validTabs = new Set<AgencyPaneTab>(['kanban', 'flow', 'task', 'config']);
    const invalidValueArb = fc.string({ minLength: 1, maxLength: 50 }).filter((s) => !validTabs.has(s as AgencyPaneTab));

    fc.assert(
      fc.property(agencyIdArb, invalidValueArb, (agencyId, invalidValue) => {
        sessionStorage.setItem(`lilka:chat:agencyPaneTab:${agencyId}`, invalidValue);
        const result = readStoredPaneTab(agencyId);
        expect(result).toBe('kanban');
      }),
      { numRuns: 100 },
    );
  });

  it('different agency IDs maintain independent tab selections', () => {
    fc.assert(
      fc.property(agencyIdArb, agencyIdArb, agencyPaneTabArb, agencyPaneTabArb, (id1, id2, tab1, tab2) => {
        fc.pre(id1 !== id2);
        writeStoredPaneTab(id1, tab1);
        writeStoredPaneTab(id2, tab2);
        expect(readStoredPaneTab(id1)).toBe(tab1);
        expect(readStoredPaneTab(id2)).toBe(tab2);
      }),
      { numRuns: 100 },
    );
  });
});
