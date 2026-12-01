import { expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';

const browser = new Window({ url: 'http://127.0.0.1/' });
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  Node: browser.Node,
  Element: browser.Element,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const ownerId = '10000000-0000-4000-8000-000000000001',
  messageId = '20000000-0000-4000-8000-000000000001',
  executionId = '30000000-0000-4000-8000-000000000001',
  source = { type: 'journal-transcript-reference', version: 1, executionId, throughSequence: 2, ownerKind: 'conversation' };
let mode = 'valid',
  aborted = 0;
const calls: any[] = [];
const reply = (input: any) => ({
  ownerId: mode === 'foreign' ? 'foreign' : (input.conversationId ?? input.taskId),
  messageId: input.messageId,
  representation: 'journal-redacted',
  source:
    mode === 'source-changed' ? { ...source, throughSequence: 3 } : input.taskId ? { ...source, ownerKind: 'task', taskInputMessageId: messageId } : source,
  parts: [
    { sequence: input.afterSequence ? 2 : 1, partIndex: 0, payload: { type: 'tool-result', output: input.afterSequence ? 'SAFE_PAGE_B' : 'SAFE_PAGE_A' } },
  ],
  nextCursor: input.afterSequence ? null : { afterSequence: 1, afterPartIndex: 0 },
  done: !!input.afterSequence,
});
const query = (input: any, options: any) => {
  calls.push(input);
  if (mode === 'pending')
    return new Promise((_, reject) =>
      options.signal.addEventListener(
        'abort',
        () => {
          aborted++;
          reject(Error('aborted'));
        },
        { once: true },
      ),
    );
  return Promise.resolve(reply(input));
};
mock.module('@/client/lilka/service', () => ({
  trpcClient: { messageRouter: { queryConversationMessageJournalPage: { query }, queryTaskMessageJournalPage: { query } } },
}));
const { JournalTranscriptDetails, validateJournalDetailsPage } = await import('@/client/lilka/features/chat/components/MessagesList/JournalTranscriptDetails');
const { residentPayloadBudget } = await import('@/client/lilka/hooks/resident-payload-budget');
const pause = () => new Promise((resolve) => setTimeout(resolve, 10));
async function mount(props: any = { ownerId, messageId, parts: [source] }) {
  const host = document.createElement('div'),
    root = createRoot(host);
  await act(async () => {
    root.render(createElement(JournalTranscriptDetails, props));
    await pause();
  });
  return {
    host,
    root,
    async close() {
      await act(async () => {
        root.unmount();
        await pause();
      });
    },
  };
}
async function open(host: HTMLElement) {
  await act(async () => {
    const details = host.querySelector('details')!;
    details.open = true;
    details.dispatchEvent(new browser.Event('toggle'));
    await pause();
  });
  await act(pause);
}
test('reference UI is explicit security-redacted journal paging, not an empty transcript; legacy unchanged', async () => {
  calls.length = 0;
  mode = 'valid';
  expect(renderToStaticMarkup(createElement(JournalTranscriptDetails, { ownerId, messageId, parts: [{ type: 'text', text: 'legacy' }] }))).toBe('');
  expect(renderToStaticMarkup(createElement(JournalTranscriptDetails, { ownerId, messageId, parts: [source] }))).toContain('journal');
  expect(calls).toHaveLength(0);
  const f = await mount();
  try {
    expect(calls).toHaveLength(0);
    await open(f.host);
    expect(f.host.textContent).toContain('SAFE_PAGE_A');
    expect(f.host.textContent).toMatch(/redaction|redação/);
    expect(residentPayloadBudget.inspect().reservedBytes).toBe(256 * 1024);
    await act(async () => {
      (f.host.querySelector('[data-journal-next]') as HTMLButtonElement).click();
      await pause();
    });
    await act(pause);
    expect(f.host.textContent).toContain('SAFE_PAGE_B');
    expect(f.host.textContent).not.toContain('SAFE_PAGE_A');
    expect(calls.at(-1)).toMatchObject({ afterSequence: 1, afterPartIndex: 0 });
    await act(() => {
      const d = f.host.querySelector('details')!;
      d.open = false;
      d.dispatchEvent(new browser.Event('toggle'));
    });
    expect(f.host.querySelector('pre')).toBeNull();
  } finally {
    await f.close();
  }
  expect(residentPayloadBudget.inspect().owners).toBe(0);
});
for (const rejected of ['foreign', 'source-changed'])
  test(`refuses ${rejected} response before showing its payload`, async () => {
    mode = rejected;
    const f = await mount();
    try {
      await open(f.host);
      expect(f.host.querySelector('pre')).toBeNull();
      expect(f.host.querySelector('[role=alert]')).not.toBeNull();
    } finally {
      await f.close();
    }
  });
test('scope changes abort pending request and require a new explicit open', async () => {
  mode = 'pending';
  aborted = 0;
  const f = await mount();
  try {
    await open(f.host);
    const count = calls.length;
    await act(async () => {
      f.root.render(createElement(JournalTranscriptDetails, { ownerId: '40000000-0000-4000-8000-000000000001', messageId, parts: [source] }));
      await pause();
    });
    expect(aborted).toBe(1);
    expect(calls.length).toBe(count);
    expect(f.host.querySelector('details')?.open).toBe(false);
  } finally {
    await f.close();
  }
  expect(residentPayloadBudget.inspect().owners).toBe(0);
});
test('strict page validation rejects raw representation, duplicate/reordered cursor, oversize and task source substitution', () => {
  mode = 'valid';
  const page = reply({ conversationId: ownerId, messageId });
  expect(validateJournalDetailsPage(page, { ownerId, messageId, source })).toEqual(page);
  for (const change of [
    (p: any) => (p.representation = 'canonical-raw'),
    (p: any) => p.parts.push(p.parts[0]),
    (p: any) => (p.nextCursor.afterPartIndex = 1),
    (p: any) => (p.parts[0].payload.output = 'x'.repeat(200000)),
    (p: any) => (p.source = { ...p.source, ownerKind: 'task', taskInputMessageId: messageId }),
  ]) {
    const p = structuredClone(page);
    change(p);
    expect(() => validateJournalDetailsPage(p, { ownerId, messageId, source })).toThrow();
  }
  expect(() => validateJournalDetailsPage(page, { ownerId, messageId, source, cursor: { afterSequence: 1, afterPartIndex: 0 } })).toThrow('CURSOR_INVALID');
});

test('task reference uses task-scoped API and pins task input identity; malformed reference never fetches', async () => {
  mode = 'valid';
  calls.length = 0;
  const taskSource = { ...source, ownerKind: 'task', taskInputMessageId: messageId },
    f = await mount({ ownerId, messageId, parts: [taskSource], kind: 'task' });
  try {
    await open(f.host);
    expect(calls.at(-1)).toMatchObject({ taskId: ownerId, messageId });
    expect(calls.at(-1)).not.toHaveProperty('conversationId');
    expect(f.host.textContent).toContain('SAFE_PAGE_A');
    const page = reply({ taskId: ownerId, messageId });
    expect(() =>
      validateJournalDetailsPage({ ...page, source: { ...taskSource, taskInputMessageId: ownerId } }, { ownerId, messageId, source: taskSource }),
    ).toThrow('SOURCE_CHANGED');
  } finally {
    await f.close();
  }
  const count = calls.length,
    bad = await mount({ ownerId, messageId, parts: [{ ...source, version: 2 }] });
  try {
    expect(bad.host.querySelector('[role=alert]')?.textContent).toContain('INVALID');
    expect(calls).toHaveLength(count);
  } finally {
    await bad.close();
  }
});
