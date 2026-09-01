import { afterEach, describe, expect, it } from 'bun:test';
import { readStoredChatDrafts, writeStoredChatDrafts } from '@/client/lilka/features/chat/chatPageStorage';

const originalLocalStorage = globalThis.localStorage;

afterEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: originalLocalStorage });
});

describe('chat draft storage', () => {
  it('restores independent text drafts by conversation', () => {
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    });

    writeStoredChatDrafts({ first: { text: 'rascunho um' }, second: { text: 'rascunho dois' } });

    expect(readStoredChatDrafts()).toEqual({ first: { text: 'rascunho um' }, second: { text: 'rascunho dois' } });
  });

  it('ignores malformed persisted state', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => '{invalid', setItem: () => {} },
    });

    expect(readStoredChatDrafts()).toEqual({});
  });
});
