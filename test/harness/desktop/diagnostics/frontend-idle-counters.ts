import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { SharedGenerationActivityManager } from '@/client/lilka/hooks/shared-generation-activity.manager';

const root = resolve(fileURLToPath(new URL('../../../../', import.meta.url)));
const source = await readFile(
  resolve(
    root,
    'docs/sdd/evidence/lilka-performance-implementation-20261021/implementation/U02-U03-preimages-74fd/src/client/lilka/features/chat/ChatPage.tsx',
  ),
  'utf8',
);
const ast = ts.createSourceFile('ChatPage.tsx', source, ts.ScriptTarget.Latest, true);
let effect = '';
function find(node: ts.Node) {
  if (
    ts.isCallExpression(node) &&
    node.expression.getText(ast) === 'useEffect' &&
    node.arguments[0]?.getText(ast).includes('queryActiveConversationGenerations')
  )
    effect = node.arguments[0].getText(ast);
  ts.forEachChild(node, find);
}
find(ast);
if (!effect) throw new Error('BASELINE_EFFECT_NOT_FOUND');
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
function clock() {
  let now = 0;
  let seq = 0;
  const timers = new Map<number, { callback: () => void; at: number; period: number }>();
  return {
    setTimeout: (callback: () => void, ms: number) => {
      const id = ++seq;
      timers.set(id, { callback, at: now + ms, period: 0 });
      return id;
    },
    setInterval: (callback: () => void, ms: number) => {
      const id = ++seq;
      timers.set(id, { callback, at: now + ms, period: ms });
      return id;
    },
    clear: (id: number) => timers.delete(id),
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        now = next[1].at;
        if (next[1].period) next[1].at += next[1].period;
        else timers.delete(next[0]);
        next[1].callback();
        await flush();
      }
      now = end;
      await flush();
    },
  };
}
async function observe(baseline: boolean, ids: string[], observers: number, visible = true) {
  const time = clock();
  let requests = 0;
  let updates = 0;
  const cleanups: Array<() => void> = [];
  const query = async () => {
    requests++;
    return { conversationIds: [] };
  };
  if (baseline) {
    const make = new Function('trpcClient', 'conversationIds', 'setGeneratingConversationIds', 'window', `return (${effect});`);
    for (let i = 0; i < observers; i++)
      cleanups.push(
        make({ messageRouter: { queryActiveConversationGenerations: { query } } }, ids, () => updates++, {
          setInterval: time.setInterval,
          clearInterval: time.clear,
        })(),
      );
  } else {
    const manager = new SharedGenerationActivityManager(
      async () => {
        requests++;
        return [];
      },
      { visible: () => visible, setTimer: time.setTimeout as any, clearTimer: time.clear as any },
    );
    for (let i = 0; i < observers; i++) cleanups.push(manager.subscribe(ids, () => updates++));
  }
  await flush();
  await time.advance(60000);
  for (const cleanup of cleanups) cleanup();
  return { requests, updates };
}
const report = {
  classification: 'controlled_actual_before_effect_and_candidate_manager_clock_not_Electron',
  windowMs: 60000,
  beforeEffectSha256: createHash('sha256').update(effect).digest('hex'),
  empty: { before: await observe(true, [], 1), candidate: await observe(false, [], 1) },
  sharedIdle: { before: await observe(true, ['a', 'b'], 2), candidate: await observe(false, ['a', 'b'], 2) },
  hidden: { before: await observe(true, ['a'], 1, false), candidate: await observe(false, ['a'], 1, false) },
};
if (
  report.empty.candidate.requests !== 0 ||
  report.sharedIdle.candidate.requests !== 5 ||
  report.sharedIdle.candidate.updates !== 0 ||
  report.hidden.candidate.requests !== 0
)
  throw new Error('IDLE_COUNTER_ORACLE_FAILED');
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
