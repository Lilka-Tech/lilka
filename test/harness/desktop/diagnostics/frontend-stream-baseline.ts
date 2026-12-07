import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, platform } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractStructuredToolErrorMessage } from '@/client/lilka/utils/infer-tool-output-status';
import { createStreamUiState, reduceStreamTextDelta } from '@/client/lilka/utils/stream-event-state';
import { makeStreamPayloads, makeToolOutput } from '../fixtures/datasets/stream-payloads';

const output = process.argv[2];
if (!output) throw new Error('Explicit output file required');
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const sourceRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const sources = [
  'src/client/lilka/utils/stream-event-state.ts',
  'src/client/lilka/utils/reasoningText.ts',
  'src/client/lilka/utils/infer-tool-output-status.ts',
  'src/client/lilka/hooks/useConversationStream.ts',
];
const sourceHashes = Object.fromEntries(await Promise.all(sources.map(async (p) => [p, sha(await readFile(resolve(sourceRoot, p), 'utf8'))])));
const rows: any[] = [];
// Warm up separately, outside measured records; all expected values come from F19.
for (let warm = 0; warm < 2; warm++) {
  const f = makeStreamPayloads({ events: 1000, think: true });
  const s = createStreamUiState();
  reduceStreamTextDelta(s, f.prefix);
  for (let i = 0; i < f.events; i++) reduceStreamTextDelta(s, f.delta);
}
for (let repetition = 0; repetition < 3; repetition++)
  for (const events of [1000, 2500, 5000])
    for (const think of repetition % 2 ? [true, false] : [false, true]) {
      Bun.gc(true); // Diagnostic checkpoint only; never forced during a timed case.
      const f = makeStreamPayloads({ events, think });
      const s = createStreamUiState();
      if (f.prefix) reduceStreamTextDelta(s, f.prefix);
      const before = process.memoryUsage();
      const cpu = process.cpuUsage();
      const t = performance.now();
      for (let i = 0; i < events; i++) reduceStreamTextDelta(s, f.delta);
      const elapsedMs = performance.now() - t;
      const used = process.cpuUsage(cpu);
      const actualSha256 = sha(s.text);
      if (actualSha256 !== f.expectedSha256) throw new Error('F19_OUTPUT_DIVERGENCE');
      rows.push({
        test: 'actual-reducer',
        repetition,
        events,
        think,
        inputCharacters: f.inputCharacters,
        elapsedMs,
        cpuUserMs: used.user / 1000,
        cpuSystemMs: used.system / 1000,
        heapDelta: process.memoryUsage().heapUsed - before.heapUsed,
        expectedSha256: f.expectedSha256,
        actualSha256,
      });
    }
for (let repetition = 0; repetition < 3; repetition++)
  for (const tools of [10, 100]) {
    const output = makeToolOutput();
    let calls = 0;
    const t = performance.now();
    for (let event = 0; event < 200; event++)
      for (let map = 0; map < 2; map++)
        for (let tool = 0; tool < tools; tool++) {
          if (extractStructuredToolErrorMessage(output) !== undefined) throw new Error('F19_TOOL_OUTPUT_DIVERGENCE');
          calls++;
        }
    rows.push({
      test: 'actual-error-parser-publish-mapping-proxy',
      repetition,
      tools,
      events: 200,
      mappings: 2,
      calls,
      outputBytes: Buffer.byteLength(output),
      elapsedMs: performance.now() - t,
    });
  }
const report = {
  blockedProfiles: [
    '20k case collection exceeded external RSS budgets (768/1536MiB) in multi-case diagnostic; do not infer leak from this alone. Full-size baseline remains pending.',
  ],
  classification: 'baseline_observed_diagnostic_not_statistical_release_gate',
  gcPolicy: 'Forced GC before each diagnostic case, outside timing; no claim of normal-session retained memory.',
  scope: 'Actual reducer/parser in Bun; publish mapping counts simulated from source; not hook/React/Electron end-to-end; no improvement claimed.',
  environment: { runtime: Bun.version, platform: platform(), arch: arch(), cpu: cpus()[0]?.model },
  sourceHashes,
  rows,
};
await mkdir(resolve(output, '..'), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ output, classification: report.classification, rows: rows.length }));
