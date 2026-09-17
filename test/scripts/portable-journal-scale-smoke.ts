import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, open, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PortableHistorySanitizer } from '@/server/lilka/harness/history/portable-history-sanitizer.service';
import { PortableJournalService } from '@/server/lilka/harness/history/portable-journal.service';

const targetLogicalBytes = Number(process.env.LILKA_JOURNAL_LOGICAL_BYTES ?? 3 * 1024 ** 3);
const physicalTargetBytes = Number(process.env.LILKA_JOURNAL_PHYSICAL_BYTES ?? 16 * 1024 ** 2);
const maxRssGrowthBytes = Number(process.env.LILKA_JOURNAL_MAX_RSS_GROWTH_MIB ?? 96) * 1024 ** 2;
if (![targetLogicalBytes, physicalTargetBytes, maxRssGrowthBytes].every((value) => Number.isFinite(value) && value > 0)) {
  throw new Error('Journal scale smoke limits must be positive numbers');
}

const root = await mkdtemp(join(tmpdir(), 'lilka-journal-scale-'));
const state = await mkdtemp(join(tmpdir(), 'lilka-journal-scale-state-'));
const relativePath = `conversations/${randomUUID()}/messages.ndjson`;
const journalPath = join(root, relativePath);
const journal = new PortableJournalService(new PortableHistorySanitizer());
const aggregateId = randomUUID();
const baselineRss = process.memoryUsage().rss;
let peakRss = baselineRss;

try {
  await mkdir(dirname(journalPath), { recursive: true });
  const handle = await open(journalPath, 'a');
  let sequence = 1;
  try {
    while ((await stat(journalPath)).size < physicalTargetBytes) {
      const batch: string[] = [];
      for (let index = 0; index < 32; index += 1) {
        const record = journal.createRecord({
          id: randomUUID(),
          kind: 'message',
          aggregateId,
          aggregateGeneration: 1,
          sequence,
          occurredAt: new Date(1_700_000_000_000 + sequence).toISOString(),
          author: { kind: sequence % 2 ? 'user' : 'assistant' },
          payload: { role: sequence % 2 ? 'user' : 'assistant', text: 'x'.repeat(48 * 1024), marker: `record-${sequence}` },
        });
        batch.push(`${JSON.stringify(record)}\n`);
        sequence += 1;
      }
      await handle.write(batch.join(''));
    }
    await handle.sync();
  } finally {
    await handle.close();
  }

  const physicalBytes = (await stat(journalPath)).size;
  const passes = Math.ceil(targetLogicalBytes / physicalBytes);
  let logicalBytesRead = 0;
  let recordsRead = 0;
  let expectedRecords = 0;
  for (let pass = 0; pass < passes; pass += 1) {
    let passRecords = 0;
    const cursorPath = join(state, `pass-${pass}.cursor.json`);
    const result = await journal.readIncremental(
      root,
      relativePath,
      cursorPath,
      () => {
        passRecords += 1;
      },
      {
        onProgress: () => {
          peakRss = Math.max(peakRss, process.memoryUsage().rss);
        },
      },
    );
    if (result.mode !== 'rebuild' || result.cursor.byteOffset !== physicalBytes) throw new Error(`Full pass ${pass} did not rebuild to EOF`);
    expectedRecords ||= passRecords;
    if (passRecords !== expectedRecords) throw new Error(`Record count changed on pass ${pass}: ${passRecords} != ${expectedRecords}`);
    recordsRead += passRecords;
    logicalBytesRead += physicalBytes;
    await rm(cursorPath, { force: true });
  }

  const resumeCursor = join(state, 'resume.cursor.json');
  const initial = await journal.readIncremental(root, relativePath, resumeCursor, () => undefined);
  const appended = journal.createRecord({
    id: randomUUID(),
    kind: 'message',
    aggregateId,
    aggregateGeneration: 1,
    sequence: initial.cursor.lastSequence + 1,
    occurredAt: new Date().toISOString(),
    author: { kind: 'assistant' },
    payload: { role: 'assistant', text: 'tail-after-multi-gib-scan' },
  });
  await journal.append(root, relativePath, appended);
  const resumedSequences: number[] = [];
  const resumed = await journal.readIncremental(root, relativePath, resumeCursor, (record) => resumedSequences.push(record.sequence));
  peakRss = Math.max(peakRss, process.memoryUsage().rss);
  const rssGrowthBytes = peakRss - baselineRss;
  if (resumed.mode !== 'tail' || resumed.recordsRead !== 1 || resumedSequences[0] !== appended.sequence) {
    throw new Error(`Incremental resume failed: ${JSON.stringify({ resumed, resumedSequences })}`);
  }
  if (rssGrowthBytes > maxRssGrowthBytes) {
    throw new Error(`RSS grew by ${(rssGrowthBytes / 1024 ** 2).toFixed(1)} MiB; budget is ${(maxRssGrowthBytes / 1024 ** 2).toFixed(1)} MiB`);
  }
  console.log(
    JSON.stringify(
      {
        physicalBytes,
        passes,
        logicalBytesRead,
        logicalGiBRead: Number((logicalBytesRead / 1024 ** 3).toFixed(2)),
        recordsPerPass: expectedRecords,
        totalRecordsValidated: recordsRead + resumed.recordsRead,
        cursor: { mode: resumed.mode, byteOffset: resumed.cursor.byteOffset, lastSequence: resumed.cursor.lastSequence },
        rss: {
          baselineMiB: Number((baselineRss / 1024 ** 2).toFixed(1)),
          peakMiB: Number((peakRss / 1024 ** 2).toFixed(1)),
          growthMiB: Number((rssGrowthBytes / 1024 ** 2).toFixed(1)),
          budgetMiB: maxRssGrowthBytes / 1024 ** 2,
        },
      },
      null,
      2,
    ),
  );
} finally {
  await Promise.all([rm(root, { recursive: true, force: true }), rm(state, { recursive: true, force: true })]);
}
