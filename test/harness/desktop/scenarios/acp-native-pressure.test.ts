import { Database } from 'bun:sqlite';
import { expect, it } from 'bun:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHarnessEnvironment } from '../runner/environment.mjs';
import { makeAcpNativePressureScenario } from './acp-local-closure.mjs';
import { assertNativePressureJournal, waitForNativePressureNarrative } from './acp-native-pressure.mjs';
import { captureNativePressureFailure, readNativePressureFailure } from './acp-native-pressure-diagnostics.mjs';
import { nativePressureOutput } from './acp-native-pressure-payload.mjs';

function parts() {
  const out: any[] = [{ type: 'reasoning', payload: { text: 'PRIVATE_PRESSURE_THINK_π🙂漢字' } }];
  for (let i = 0; i < 2000; i++) {
    const toolCallId = `pressure-native-${String(i).padStart(4, '0')}`;
    out.push(
      { type: 'tool-call', payload: { toolCallId } },
      {
        type: 'tool-result',
        payload: {
          toolCallId,
          output: nativePressureOutput(i),
        },
      },
    );
  }
  return out;
}
it('required default is exactly 2000 Unicode results of 4096 UTF-8 bytes; legacy remains separate', () => {
  const scenario = makeAcpNativePressureScenario();
  const results = scenario.turns[0].steps.filter((step) => step.type === 'tool-update');
  expect(results.length).toBe(2000);
  for (const [index, result] of results.entries()) {
    expect(Buffer.byteLength(result.output)).toBe(4096);
    expect(result.output).toBe(nativePressureOutput(index));
    expect(new TextDecoder('utf-8', { fatal: true }).decode(new TextEncoder().encode(result.output))).toBe(result.output);
  }
  const legacy = makeAcpNativePressureScenario({
    profile: 'legacy-64-repetitions',
  });
  expect(legacy.id).not.toBe(scenario.id);
  expect(legacy.turns[0].steps.find((step) => step.type === 'tool-update').output).toBe('NATIVE_RESULT_0_' + 'π🙂漢字'.repeat(64));
  expect(() => nativePressureOutput(2000)).toThrow('PAYLOAD_INVALID');
});
it('failure diagnostics count actual file-SQLite UTF-8 payloads without returning raw content or all ranges', async () => {
  const environment = await createHarnessEnvironment();
  const database = environment.env.LILKA_DATABASE_PATH;
  const db = new Database(database, { create: true });
  try {
    db.exec(`CREATE TABLE conversation_generation_run_entity(id TEXT,conversationId TEXT,status TEXT,errorCode TEXT,canResend INTEGER);
      CREATE TABLE message_entity(id TEXT,conversationId TEXT,role TEXT,lifecycleStatus TEXT,generationRunId TEXT,content TEXT,streamParts TEXT);
      CREATE TABLE execution_trace_entity(id TEXT,conversationId TEXT,status TEXT);
      CREATE TABLE response_part_batch_entity(id TEXT,executionId TEXT,modelCallId TEXT,partIndexStart INTEGER,partIndexEnd INTEGER,digest TEXT,body TEXT);`);
    db.query('INSERT INTO conversation_generation_run_entity VALUES(?,?,?,?,?)').run('run', 'owned', 'failed', 'STREAM_CAPACITY', 0);
    db.query('INSERT INTO execution_trace_entity VALUES(?,?,?)').run('trace', 'owned', 'failed');
    db.query('INSERT INTO execution_trace_entity VALUES(?,?,?)').run('foreign-trace', 'foreign', 'completed');
    const raw = 'PRIVATE_NEVER_RETURN_π🙂漢字'.repeat(4096);
    db.query('INSERT INTO message_entity VALUES(?,?,?,?,?,?,?)').run('assistant', 'owned', 'assistant', 'failed', 'run', raw, '[]');
    const insert = db.query('INSERT INTO response_part_batch_entity VALUES(?,?,?,?,?,?,?)');
    for (let index = 0; index < 40; index++) insert.run(`batch-${index}`, 'trace', 'call', index * 16, index * 16 + 15, 'a'.repeat(64), raw);
    insert.run('foreign', 'foreign-trace', 'foreign', 0, 0, 'b'.repeat(64), 'FOREIGN_SECRET');
    db.exec('ALTER TABLE conversation_generation_run_entity ADD COLUMN error TEXT');
    db.query('UPDATE conversation_generation_run_entity SET error=?').run('MAPPER_LIMIT:' + 'E'.repeat(2048));
    db.exec(
      'CREATE TABLE execution_model_call_entity(id TEXT,executionId TEXT,status TEXT,phase TEXT,nextPartIndex INTEGER); CREATE TABLE trace_event_entity(traceId TEXT,type TEXT,modelCallId TEXT,sequence INTEGER,payload TEXT)',
    );
    db.query('INSERT INTO execution_model_call_entity VALUES(?,?,?,?,?)').run('call', 'trace', 'failed', 'initial', 640);
    db.query('INSERT INTO trace_event_entity VALUES(?,?,?,?,?)').run(
      'trace',
      'model.response.failed',
      'call',
      42,
      JSON.stringify({
        error: 'Run transcript retention exceeds4MiB',
        code: 'STREAM_CAPACITY',
        output: raw,
      }),
    );
    db.query('INSERT INTO trace_event_entity VALUES(?,?,?,?,?)').run(
      'trace',
      'model.response.failed',
      'call',
      43,
      JSON.stringify({ error: 'MAPPER_LIMIT', code: 'STREAM_CAPACITY' }),
    );
    db.query('INSERT INTO trace_event_entity VALUES(?,?,?,?,?)').run(
      'foreign-trace',
      'model.response.failed',
      'foreign',
      44,
      JSON.stringify({ error: 'FOREIGN_SECRET' }),
    );
    const report = await readNativePressureFailure(database, 'owned');
    expect(report.runs[0].error.length).toBe(1024);
    expect(report.runs[0].errorBytes).toBeGreaterThan(1024);
    expect(report.calls).toEqual([
      {
        id: 'call',
        executionId: 'trace',
        status: 'failed',
        phase: 'initial',
        nextPartIndex: 640,
      },
    ]);
    expect(report.terminalErrors.length).toBe(2);
    expect(report.terminalErrors[0].error).toBe('MAPPER_LIMIT');
    expect(report.terminalErrors[1].error).toBeNull();

    expect(report.journal.batches).toBe(40);
    expect(report.journal.parts).toBe(640);
    expect(report.journal.bodyBytes).toBe(Buffer.byteLength(raw) * 40);
    expect(report.journal.redactedBodyBytes).toBe(Buffer.byteLength(raw) * 40);
    expect(report.journal.canonicalBodyBytes).toBeNull();
    expect(report.journal.latestRanges.length).toBe(32);
    expect(report.journal.omittedRanges).toBe(8);
    expect(report.journal.firstPartIndex).toBe(0);
    expect(report.journal.lastPartIndex).toBe(639);
    expect(report.messages[0].contentBytes).toBe(Buffer.byteLength(raw));
    expect(JSON.stringify(report)).not.toContain('PRIVATE_NEVER_RETURN');
    expect(JSON.stringify(report)).not.toContain('FOREIGN_SECRET');
    expect(JSON.stringify(report).length).toBeLessThan(16000);
    const failure = new Error('PRIMARY_PRESSURE_FAILURE');
    const capture = await captureNativePressureFailure(
      {
        environment,
        client: {
          messageRouter: {
            queryGenerationResourceDiagnostics: {
              query: async () => {
                throw Error('RPC_UNAVAILABLE');
              },
            },
          },
        },
      },
      'owned',
      {
        acceptedSequence: [0],
        events: [{ type: 'barrier', detail: 'PRIVATE_EVENT_PAYLOAD' }],
      },
      'native-burst-held',
      failure,
    );
    expect(capture.stage).toBe('native-burst-held');
    expect(capture.resources.status).toBe('unavailable');
    expect(capture.sql.status).toBe('available');
    const artifact = await readFile(path.join(environment.paths.artifacts, 'acp-native-pressure-failure.json'), 'utf8');
    expect(artifact).toContain('PRIMARY_PRESSURE_FAILURE');
    expect(artifact).not.toContain('PRIVATE_EVENT_PAYLOAD');
    expect(failure.message).toBe('PRIMARY_PRESSURE_FAILURE');
    db.exec('ALTER TABLE response_part_batch_entity ADD COLUMN canonicalBody TEXT; ALTER TABLE response_part_batch_entity ADD COLUMN canonicalDigest TEXT;');
    const canonical = 'OWNED_CANONICAL_π🙂'.repeat(1000);
    db.query('UPDATE response_part_batch_entity SET canonicalBody=?,canonicalDigest=? WHERE executionId=?').run(canonical, 'c'.repeat(64), 'trace');
    const both = await readNativePressureFailure(database, 'owned');
    expect(both.journal.canonicalBodyBytes).toBe(Buffer.byteLength(canonical) * 40);
    expect(both.journal.redactedBodyBytes).toBe(Buffer.byteLength(raw) * 40);
    expect(both.journal.latestRanges[0].canonicalDigest).toBe('c'.repeat(64));
    expect(JSON.stringify(both)).not.toContain('OWNED_CANONICAL');
  } finally {
    db.close();
    await environment.cleanup();
  }
});
it('journal oracle requires exactly2000 logical native calls and Unicode ACKs', () => {
  expect(assertNativePressureJournal(parts())).toMatchObject({
    logicalNativeCalls: 2000,
    nativeResults: 2000,
    lilkaEffects: 0,
  });
});
it('missing result, duplicate result and malformed Unicode fail independently', () => {
  const missing = parts();
  missing.pop();
  expect(() => assertNativePressureJournal(missing)).toThrow('COUNTS');
  const duplicate = parts();
  duplicate.push(duplicate.at(-1));
  expect(() => assertNativePressureJournal(duplicate)).toThrow('DUPLICATE');
  const corrupt = parts();
  corrupt[2].payload.output += '�';
  expect(() => assertNativePressureJournal(corrupt)).toThrow('UNICODE');
});
it('native independent RAW oracle pages beyond 256 batches without retaining transcript or accepting corruption', async () => {
  const { createJournalReferenceFixture } = await import('../fixtures/datasets/journal-reference');
  const { createNativePressureJournalOracle } = await import('./acp-native-pressure.mjs');
  const { visitNativePressureJournal } = await import('./acp-native-pressure-journal.mjs');
  const rows = [
    { type: 'text-delta', text: 'PRESSURE_ACP_PREFIX' },
    ...parts().map(({ type, payload }: any) => ({ type, ...payload })),
    { type: 'text-delta', text: 'PRESSURE_ACP_FINAL' },
  ];
  // A repeated native tool-call snapshot exercises 6000+ journal parts, not 2000 Lilka effects.
  const expanded = rows.flatMap((part: any) => (part.type === 'tool-call' ? [part, part] : [part]));
  const f = await createJournalReferenceFixture({ parts: expanded });
  try {
    expect(f.batches.length).toBeGreaterThan(256);
    const result = await visitNativePressureJournal(f.db.options.database, f.conversationId, createNativePressureJournalOracle());
    expect(result.batches).toBe(f.batches.length);
    expect(result.parts).toBe(expanded.length);
    expect(result.counts.nativeResults).toBe(2000);
    expect(result.canonicalBytes).toBeGreaterThan(8192000);
    expect(result.pageLimit).toBe(1);
    await f.db.query("UPDATE response_part_batch_entity SET canonicalDigest='wrong' WHERE id=?", [f.batches[300].id]);
    await expect(visitNativePressureJournal(f.db.options.database, f.conversationId, createNativePressureJournalOracle())).rejects.toThrow('DIGEST');
  } finally {
    await f.close();
  }
});
it('public JSON and Markdown exports contain every native result and canonical part rather than a journal sentinel', async () => {
  const { assertNativePressureJsonExport, assertNativePressureMarkdownExport } = await import('./acp-native-pressure.mjs');
  const source = parts().map((part) => ({ ...part.payload, type: part.type }));
  const document = {
    messages: [
      {
        id: 'assistant',
        role: 'assistant',
        generationRunId: 'run',
        lifecycleStatus: 'completed',
        content: 'PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL',
        streamParts: source,
      },
    ],
  };
  const proof = assertNativePressureJsonExport(document, {
    messageId: 'assistant',
    runId: 'run',
  });
  expect(proof.nativeResults).toBe(2000);
  expect(proof.parts).toBe(source.length);
  const markdown =
    '# fixture\n\n## assistant\n\nPRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL\n\n    [\n' +
    source.map((part, index) => `    ${index ? ',' : ''}${JSON.stringify(part)}\n`).join('') +
    '    ]\n';
  expect(assertNativePressureMarkdownExport(markdown, proof).partsSha256).toBe(proof.partsSha256);
  expect(() =>
    assertNativePressureJsonExport(
      {
        ...document,
        messages: [
          {
            ...document.messages[0],
            streamParts: [{ type: 'journal-transcript-reference' }],
          },
        ],
      },
      { messageId: 'assistant', runId: 'run' },
    ),
  ).toThrow('REFERENCE');
  expect(() =>
    assertNativePressureJsonExport(document, {
      messageId: 'foreign',
      runId: 'run',
    }),
  ).toThrow('ASSISTANT');
  expect(() => assertNativePressureMarkdownExport(markdown.replace(nativePressureOutput(1999), 'WRONG'), proof)).toThrow('UNICODE');
  const refinement = {
    type: 'tool-call',
    toolCallId: 'pressure-native-0000',
    input: { refinement: 'must survive' },
  };
  const refined = [source[0], source[1], refinement, ...source.slice(2)],
    refinedProof = assertNativePressureJsonExport(
      {
        ...document,
        messages: [{ ...document.messages[0], streamParts: refined }],
      },
      { messageId: 'assistant', runId: 'run' },
    );
  expect(refinedProof.partsSha256).not.toBe(proof.partsSha256);
  expect(refinedProof.parts).toBe(proof.parts + 1);
  expect(() => assertNativePressureMarkdownExport(markdown, refinedProof)).toThrow('DIFFERENT');
});
it('two-reopen oracle preserves canonical IDs, anchors and every immutable raw journal digest instead of accepting a small narrative alone', async () => {
  const { assertNativePressureReopened } = await import('./acp-native-pressure.mjs');
  const reference = {
    type: 'journal-transcript-reference',
    version: 1,
    executionId: 'trace',
    throughSequence: 6004,
    ownerKind: 'conversation',
  };
  const before = {
    runs: [{ id: 'run', status: 'completed', errorCode: null }],
    messages: [
      {
        id: 'assistant',
        role: 'assistant',
        generationRunId: 'run',
        lifecycleStatus: 'completed',
        content: JSON.stringify('PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL'),
        streamParts: JSON.stringify([reference]),
      },
    ],
    anchors: [
      {
        id: 'assistant',
        executionId: 'trace',
        modelCallId: 'call',
        actorUserId: 'principal',
      },
    ],
    traces: [
      {
        id: 'trace',
        status: 'completed',
        generationRunId: 'run',
        principalId: 'principal',
        projectId: 'project',
      },
    ],
    calls: [
      {
        id: 'call',
        executionId: 'trace',
        status: 'completed',
        phase: 'initial',
      },
    ],
  };
  const journal = {
    batches: 500,
    parts: 6004,
    canonicalBytes: 10000000,
    modelCalls: 1,
    ledgerSha256: 'immutable-raw-batches',
    text: 'PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL',
    counts: { nativeResults: 2000, partsSha256: 'all-original-parts' },
  };
  for (let restart = 0; restart < 2; restart++)
    expect(assertNativePressureReopened(before, structuredClone(before), journal, structuredClone(journal)).committedLedgerPreserved).toBe(true);
  const replaced = structuredClone(before);
  replaced.messages[0].id = 'replacement';
  expect(() => assertNativePressureReopened(before, replaced, journal, journal)).toThrow('CANONICAL_CHANGED');
  const foreign = structuredClone(before);
  foreign.anchors[0].modelCallId = 'foreign';
  expect(() => assertNativePressureReopened(before, foreign, journal, journal)).toThrow('CANONICAL_CHANGED');
  expect(() =>
    assertNativePressureReopened(before, before, journal, {
      ...journal,
      ledgerSha256: 'lost-or-rewritten-raw-batch',
    }),
  ).toThrow('JOURNAL_CHANGED');
  expect(() =>
    assertNativePressureReopened(before, before, journal, {
      ...journal,
      counts: { ...journal.counts, nativeResults: 1999 },
    }),
  ).toThrow('RESULTS_CHANGED');
  const invalid = structuredClone(before);
  invalid.calls[0].status = 'streaming';
  expect(() => assertNativePressureReopened(invalid, invalid, journal, journal)).toThrow('ANCHOR_OWNER');
});
it('long native replay has an explicit bounded lifetime and a real correlated control-endpoint health proof', async () => {
  const { validateAcpScenario } = await import('../fixtures/acp/scenario.mjs');
  const { createAcpFixtureEndpoint } = await import('../fixtures/acp/launch.mjs');
  const { mkdir } = await import('node:fs/promises');
  const scenario = {
    version: 1,
    id: 'native-health-contract',
    lifetimeProfile: 'native-pressure-replay',
    watchdogMs: 600000,
    turns: [{ steps: [{ type: 'text', text: 'HEALTH_ONLY_NO_INFERENCE' }] }],
  };
  expect(validateAcpScenario(scenario).watchdogMs).toBe(600000);
  expect(() => validateAcpScenario({ ...scenario, lifetimeProfile: undefined })).toThrow('WATCHDOG');
  expect(() => validateAcpScenario({ ...scenario, watchdogMs: 600001 })).toThrow('WATCHDOG');
  const environment = await createHarnessEnvironment(),
    directory = path.join(environment.paths.data, 'native-health');
  await mkdir(directory);
  let endpoint;
  try {
    endpoint = await createAcpFixtureEndpoint({ directory, scenario });
    expect(await endpoint.health()).toEqual({ alive: true, check: 1 });
    expect(await endpoint.health()).toEqual({ alive: true, check: 2 });
    expect(endpoint.events).toEqual([]);
    expect(endpoint.acceptedSequence).toEqual([]);
    expect(endpoint.owned.size).toBe(0);
    await endpoint.stop();
    await expect(endpoint.health()).rejects.toThrow('ENDPOINT_UNAVAILABLE');
  } finally {
    await endpoint?.stop();
    await environment.cleanup();
  }
});

it('foreground quiet measurement navigates away before asserting transport cleanup', async () => {
  const { closeNativePressureForeground } = await import('./acp-native-pressure.mjs');
  const order: string[] = [];
  let url = 'http://private/work';
  const mounted = { streams: { transport: { owners: 2, activeResultOwners: 1, connections: 1 } } };
  const proof = await closeNativePressureForeground({
    client: {
      messageRouter: {
        queryGenerationResourceDiagnostics: {
          query: async () => {
            order.push('observe-mounted');
            return mounted;
          },
        },
      },
    },
    page: {
      goto: async (target: string) => {
        order.push('navigate:' + target);
        url = target;
      },
      url: () => url,
    },
  });
  expect(order).toEqual(['observe-mounted', 'navigate:about:blank']);
  expect(proof.mountedResources).toBe(mounted);
  expect(proof.scope).toBe('foreground-closed-quiet');
  await expect(
    closeNativePressureForeground({
      client: { messageRouter: { queryGenerationResourceDiagnostics: { query: async () => mounted } } },
      page: { goto: async () => {}, url: () => '/still-mounted' },
    }),
  ).rejects.toThrow('FOREGROUND_NOT_CLOSED');
});

it('waits for canonical narrative and exact message detail to commit to the DOM', async () => {
  let narrativeCommitted = false,
    detailCommitted = false;
  const calls: string[] = [];
  const detail = { count: async () => (detailCommitted ? 1 : 0), isVisible: async () => detailCommitted };
  const article = {
    count: async () => (narrativeCommitted ? 1 : 0),
    isVisible: async () => narrativeCommitted,
    getByText: (text: string, options: { exact: boolean }) => {
      expect(text).toBe('PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL');
      expect(options.exact).toBe(true);
      return { isVisible: async () => narrativeCommitted };
    },
  };
  const context = {
    signal: new AbortController().signal,
    page: {
      locator: (selector: string) => {
        calls.push(selector);
        if (selector === 'article.lk-agent-response') return { filter: () => article };
        expect(selector).toBe('[data-journal-transcript-detail="canonical-message"]');
        return detail;
      },
    },
  };
  const pending = waitForNativePressureNarrative(context, 'canonical-message');
  let settled = false;
  void pending.then(() => {
    settled = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(settled).toBe(false);
  narrativeCommitted = true;
  await new Promise((resolve) => setTimeout(resolve, 120));
  expect(settled).toBe(false);
  detailCommitted = true;
  expect(await pending).toBe(detail);
  expect(calls).toHaveLength(2);
});
