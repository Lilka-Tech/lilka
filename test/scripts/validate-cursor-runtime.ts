import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AcpUserPromptCoordinator } from '../../src/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { StreamIdlePauseTracker } from '../../src/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpProcessManager } from '../../src/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '../../src/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { ToolCallPermissionKind } from '../../src/server/shared/enums/tools/tool-call-permission-kind.enum';
import { FileValidationService } from '../../src/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../utils/logger.mock';

// Live provider smoke: run manually; every session uses a temporary workspace.
if (process.env.LILKA_RUN_REAL_CURSOR !== 'true') throw new Error('Set LILKA_RUN_REAL_CURSOR=true to run live Cursor validation');
const logger = createPinoLoggerMock() as any;
const cwd = await mkdtemp(join(tmpdir(), 'lilka-cursor-real-'));
const evidence: any = { cwd, startedAt: new Date().toISOString(), phases: [], tools: [] };
const log = (phase: string, data: any) => {
  evidence.phases.push({ phase, ...data });
  console.log(JSON.stringify({ phase, ...data }));
};
const definition = {
  name: 'qa_ping',
  description: 'Return an isolated QA marker. Call exactly once when requested.',
  group: 'workspace',
  parametersSchema: { type: 'object', properties: { label: { type: 'string' } }, required: ['label'], additionalProperties: false },
};
const dispatcher = {
  getSchema: (name: string) => (name === 'qa_ping' ? definition : null),
  execute: async (name: string, args: any) => {
    evidence.tools.push({ name, label: args.label, runId: args.__generationRunId });
    return { marker: 'LILKA_MCP_OK', label: args.label };
  },
  listAll: () => [definition],
  has: (name: string) => name === 'qa_ping',
} as any;
const registry = { get: () => undefined, getAll: () => ({}), values: () => [] } as any;
const adapter = new AcpStreamAdapter(
  new AcpProcessManager(logger),
  new FileValidationService(logger),
  dispatcher,
  registry,
  { assertExecutableAllowed: () => undefined } as any,
  new AcpUserPromptCoordinator(),
  new StreamIdlePauseTracker(),
  logger,
);
const agent: any = {
  id: '927554fe-9f54-4470-b147-232d6b04940e',
  name: 'Isolated Cursor QA',
  type: 'acp',
  acpCommand: process.env.LILKA_CURSOR_COMMAND ?? 'cursor-agent',
  acpArgs: '["acp"]',
  systemPrompt: 'Answer the isolated QA requests briefly. When asked to call qa_ping, use the lilka-workspace MCP tool. Do not use filesystem or shell.',
  toolCallPermissions: [{ kind: ToolCallPermissionKind.TOOL, tool: { ...definition, kind: 'builtin', status: 'ready' } }],
};
let connection: any;
const open = async () => {
  const timer = new AbortController();
  const timeout = setTimeout(() => timer.abort(), 55000);
  try {
    return await adapter.openConnection({ agent, workspaceCwd: cwd, abortSignal: timer.signal });
  } finally {
    clearTimeout(timeout);
  }
};
async function turn(label: string, prompt: string, cancel = false) {
  const control = new AbortController();
  const timeout = setTimeout(() => control.abort(), 90000);
  let text = '';
  let chunks = 0;
  try {
    const gen = adapter.generateStream({
      agent,
      history: [],
      userPrompt: prompt,
      connection,
      keepAlive: true,
      workspaceCwd: cwd,
      abortSignal: control.signal,
      generationRunId: crypto.randomUUID() as any,
    });
    while (true) {
      const next = await gen.next();
      if (next.done) {
        log(label, { ok: true, text, finishReason: next.value.finishReason, chunks });
        break;
      }
      chunks++;
      if (next.value.type === 'text-delta') text += next.value.text;
      if (cancel && text.length > 0 && !control.signal.aborted) {
        control.abort();
      }
    }
  } catch (error) {
    log(label, { ok: false, error: String(error), text, chunks, aborted: control.signal.aborted });
  } finally {
    clearTimeout(timeout);
  }
}
try {
  connection = await open();
  log('initialize', { ok: true, discovery: adapter.toDiscoveryResult(connection) });
  await turn('first', 'Reply with exactly FIRST_OK.');
  await turn('second', 'Reply with exactly SECOND_OK.');
  await turn('mcp', 'Call qa_ping with label cursor-live exactly once. Then report the marker returned by that tool.');
  await turn('cancel', 'Count from 1 to 200 with one number per line.', true);
  await adapter.closeConnection(connection);
  connection = await open();
  await turn('resume', 'Reply with exactly RESUMED_OK.');
  log('tool-readback', { calls: evidence.tools });
  const phase = (name: string) => evidence.phases.find((item: any) => item.phase === name);
  evidence.checks = {
    twoTurns: phase('first')?.text.includes('FIRST_OK') && phase('second')?.text.includes('SECOND_OK'),
    mcp: evidence.tools.length === 1 && phase('mcp')?.text.includes('LILKA_MCP_OK'),
    cancel: phase('cancel')?.aborted === true,
    resume: phase('resume')?.text.includes('RESUMED_OK'),
  };
  if (Object.values(evidence.checks).some((value) => value !== true)) process.exitCode = 1;
  log('checks', evidence.checks);
} catch (error) {
  log('fatal', { error: String(error) });
  process.exitCode = 1;
} finally {
  if (connection) await adapter.closeConnection(connection).catch(() => {});
  try {
    await mkdir('temp', { recursive: true });
    await writeFile('temp/cursor-real-smoke-result.json', JSON.stringify(evidence, null, 2));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
