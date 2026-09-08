// Client render microbenchmark (happy-dom + react-dom).
//
// Measures the cost of the React render path the renderer actually uses, on a
// real Lilka component, without needing Electron or a live server. It mounts the
// component library the same way the client unit tests do (happy-dom Window +
// react-dom/client + act), then measures:
//   * initial mount of a large list (N ConvItem rows)
//   * a re-render with changed props (reconciliation cost)
//   * unmount/teardown cost
//
// This complements the existing CDP-based route-to-paint smoke
// (test/scripts/workspace-navigation-performance-smoke.mjs), which measures the
// full Electron renderer end-to-end. Here we isolate component render cost in a
// fast, deterministic, headless environment — good for catching a component that
// becomes O(n^2) to render before it shows up as a long task in the app.
//
// Run: bun test/performance/client/render.bench.tsx
//
// Note: happy-dom is a devDependency and react-dom is a dependency. If the
// component's props/signature drift, this fails to compile — intentionally.

import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem';

import { parseArgs } from '../lib/args.mjs';
import { compareToBaseline, comparisonToMarkdown, loadBaseline, saveBaseline } from '../lib/baseline.mjs';
import { environmentInfo } from '../lib/bench-runner.mjs';
import { microbenchToMarkdown, printSuiteSummary, writeJsonReport, writeMarkdownReport } from '../lib/reporters.mjs';
import { CpuMeter, memorySnapshot, nowMs } from '../lib/resource-sampler.mjs';
import { round, summarize } from '../lib/stats.mjs';

const args = parseArgs();
const suiteLabel = 'client-render';
const rows = args.number('rows', 200)!;
const mountIterations = args.number('mount-iterations', 40)!;
const rerenderIterations = args.number('rerender-iterations', 60)!;

// Install a DOM into globalThis exactly like the client unit tests do.
const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  HTMLElement: browser.HTMLElement,
  SVGElement: browser.SVGElement,
  Node: browser.Node,
  Event: browser.Event,
  MouseEvent: browser.MouseEvent,
  navigator: browser.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const { createElement, Fragment } = await import('react');

/** A representative list of ConvItem rows (the conversation sidebar pattern). */
function ConversationList({ count, revision }: { count: number; revision: number }) {
  return createElement(
    Fragment,
    null,
    ...Array.from({ length: count }, (_value, index) =>
      createElement(ConvItem, {
        key: `c-${index}`,
        id: `c-${index}`,
        title: `Conversation ${index} — revision ${revision}`,
        kind: index % 3 === 0 ? 'agency' : 'agent',
        worktreeBranch: index % 4 === 0 ? `feature/branch-${index}` : undefined,
      }),
    ),
  );
}

async function measure(label: string, iterations: number, run: (iteration: number) => Promise<void>) {
  // Warmup
  await run(0);
  const durations: number[] = [];
  const cpu = new CpuMeter().start();
  const memBefore = memorySnapshot();
  for (let index = 1; index <= iterations; index += 1) {
    const start = nowMs();
    await run(index);
    durations.push(nowMs() - start);
  }
  const cpuReading = cpu.read();
  const memAfter = memorySnapshot();
  return {
    name: label,
    iterations,
    opsPerSecond: round((iterations / durations.reduce((sum, value) => sum + value, 0)) * 1000),
    latencyMs: summarize(durations),
    cpu: { userMs: round(cpuReading.userMs), systemMs: round(cpuReading.systemMs), cpuPercent: round(cpuReading.cpuPercent) },
    memory: { gcApplied: false, heapUsedDeltaMiB: round(memAfter.heapUsedMiB - memBefore.heapUsedMiB), rssDeltaMiB: round(memAfter.rssMiB - memBefore.rssMiB) },
  };
}

const results = [];

// 1. Mount cost: fresh root + render N rows + unmount each iteration.
results.push(
  await measure(`mount+unmount list (${rows} rows)`, mountIterations, async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    await act(async () => root.render(createElement(ConversationList, { count: rows, revision: 0 })));
    await act(async () => root.unmount());
    container.remove();
  }),
);

// 2. Re-render cost: keep one root, change props (reconciliation only).
{
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  await act(async () => root.render(createElement(ConversationList, { count: rows, revision: 0 })));
  results.push(
    await measure(`re-render list (${rows} rows, prop change)`, rerenderIterations, async (iteration) => {
      await act(async () => root.render(createElement(ConversationList, { count: rows, revision: iteration })));
    }),
  );
  await act(async () => root.unmount());
  container.remove();
}

const report = {
  suite: 'Client render — ConvItem list (happy-dom + react-dom)',
  kind: 'client-render',
  startedAt: new Date().toISOString(),
  environment: environmentInfo(),
  config: { rows, mountIterations, rerenderIterations },
  results,
};

printSuiteSummary(report);

const markdown = microbenchToMarkdown(report);
const baseline = loadBaseline(suiteLabel);
const comparison = compareToBaseline(report, baseline, { tolerancePercent: args.number('tolerance', 25) });

if (args.has('update-baseline')) {
  const savedTo = saveBaseline(report, suiteLabel);
  process.stdout.write(`\n[client-render] baseline updated: ${savedTo}\n`);
}
if (!args.has('no-report')) {
  writeJsonReport(report, suiteLabel);
  writeMarkdownReport(`${markdown}\n${comparisonToMarkdown(comparison)}`, suiteLabel);
}

process.stdout.write(`\n${comparisonToMarkdown(comparison)}`);
if ((comparison.inconclusive || comparison.regressions.length > 0) && args.has('fail-on-regression')) {
  process.exitCode = 1;
}

setTimeout(() => process.exit(process.exitCode ?? 0), 100).unref();
