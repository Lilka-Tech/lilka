import { describe, expect, it } from 'bun:test';
import { workBrowserStreamJournal } from '@/server/lilka/tools/application/services/work-browser-stream-journal.context';

describe('workBrowserStreamJournal', () => {
  it('emits work-browser-command stream events while tracking', async () => {
    const collected: unknown[] = [];
    async function* stream() {
      workBrowserStreamJournal.emitBridgeCommand({
        projectId: 'p1',
        command: 'list_tabs',
        ok: true,
      });
      yield { type: 'text-delta' as const, text: 'hi' };
      return { text: 'hi', streamParts: [] };
    }

    for await (const chunk of workBrowserStreamJournal.track((c) => collected.push(c), stream())) {
      expect(chunk.type).toBe('text-delta');
    }

    expect(collected).toEqual([
      {
        type: 'stream-event',
        eventType: 'work-browser-command',
        projectId: 'p1',
        command: 'list_tabs',
        ok: true,
      },
    ]);
  });

  it('does not emit when no journal context is active', () => {
    expect(() =>
      workBrowserStreamJournal.emitBridgeCommand({ projectId: 'p', command: 'navigate', ok: false, code: 'no_tab' }),
    ).not.toThrow();
  });
});
