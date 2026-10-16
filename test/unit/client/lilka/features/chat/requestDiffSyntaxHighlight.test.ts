import { beforeEach, describe, expect, it } from 'bun:test';
import type { DiffSyntaxToken } from '@/client/lilka/features/chat/components/ChangesPanel/diffSyntaxHighlight';

let instance: ControlledWorker;
class ControlledWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  jobs: Array<{ id: number }> = [];
  constructor() {
    instance = this;
  }
  postMessage(job: { id: number }) {
    this.jobs.push(job);
  }
  terminate() {}
  reply(tokens: DiffSyntaxToken[][] = []) {
    const job = this.jobs.shift();
    if (job) this.onmessage?.({ data: { id: job.id, tokens } });
  }
}
const { createDiffSyntaxHighlightClient } = await import('@/client/lilka/features/chat/components/ChangesPanel/requestDiffSyntaxHighlight');
let requestDiffSyntaxHighlight: ReturnType<typeof createDiffSyntaxHighlightClient>;
beforeEach(() => {
  requestDiffSyntaxHighlight = createDiffSyntaxHighlightClient(async () => new ControlledWorker() as unknown as Worker);
});
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const source = () => [{ type: '+' as const, content: 'const answer = 42;', newLineNumber: 1 }];

describe('diff worker scheduling', () => {
  it('drops cancelled queued hunks and reuses tokens across remounts', async () => {
    const first = requestDiffSyntaxHighlight(source(), 'a.ts');
    const cancelled = requestDiffSyntaxHighlight(source(), 'b.ts');
    const lines = source();
    const third = requestDiffSyntaxHighlight(lines, 'c.ts');
    cancelled.cancel();
    await tick();
    expect(instance.jobs).toHaveLength(1);
    instance.reply();
    await first.result;
    await tick();
    expect(instance.jobs).toHaveLength(1);
    const tokens = [[{ text: 'const', start: 0, end: 5, className: 'hljs-keyword' }]];
    instance.reply(tokens);
    expect(await third.result).toEqual(tokens);
    expect(await cancelled.result).toEqual([]);
    expect(await requestDiffSyntaxHighlight(lines, 'c.ts').result).toEqual(tokens);
    expect(instance.jobs).toHaveLength(0);
  });

  it('reuses tokens for a new array identity with identical content (diff refetch)', async () => {
    const tokens = [[{ text: 'const', start: 0, end: 5, className: 'hljs-keyword' }]];
    const first = requestDiffSyntaxHighlight(source(), 'file.ts');
    await tick();
    expect(instance.jobs).toHaveLength(1);
    instance.reply(tokens);
    expect(await first.result).toEqual(tokens);
    // A refetch yields a brand-new array of identical content; it must not enqueue
    // another worker job and must resolve synchronously from the content cache.
    const refetched = requestDiffSyntaxHighlight(source(), 'file.ts');
    expect(await refetched.result).toEqual(tokens);
    await tick();
    expect(instance.jobs).toHaveLength(0);
  });

  it('settles active and queued work if the worker fails, then permits retry', async () => {
    const first = requestDiffSyntaxHighlight(source(), 'a.ts');
    const second = requestDiffSyntaxHighlight(source(), 'b.ts');
    await tick();
    instance.onerror?.();
    expect(await first.result).toEqual([]);
    expect(await second.result).toEqual([]);
    const retry = requestDiffSyntaxHighlight(source(), 'a.ts');
    await tick();
    expect(instance.jobs).toHaveLength(1);
    instance.reply();
    expect(await retry.result).toEqual([]);
  });
});
