/** Opt-in real OpenCode ACP check. Uses existing auth/model in an isolated data directory. */
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

if (process.env.LILKA_RUN_REAL_OPENCODE_QA !== '1') throw new Error('Set LILKA_RUN_REAL_OPENCODE_QA=1 to allow real provider requests.');
const free = process.argv.includes('--free');
const command = process.env.LILKA_OPENCODE_COMMAND ?? 'opencode';
const timeoutMs = Number(process.env.LILKA_REAL_QA_TIMEOUT_MS ?? '60000');
if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) throw new Error('LILKA_REAL_QA_TIMEOUT_MS must be 1000..120000.');
const output = process.env.LILKA_REAL_QA_OUTPUT;
const root = await mkdtemp(join(tmpdir(), 'lilka-opencode-real-smoke-'));
const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
const adapter = new AcpStreamAdapter(
  new AcpProcessManager(logger),
  new FileValidationService(logger),
  { getSchema: () => null, listAll: () => [] } as never,
  { values: () => [] } as never,
  { assertExecutableAllowed() {} } as never,
  new AcpUserPromptCoordinator(),
  new StreamIdlePauseTracker(),
  logger,
);
const observations: Record<string, unknown>[] = [];
const proofFile = join(root, 'qa-ping-proof.jsonl');
let phase = 'setup';
const secrets: string[] = [];
const collectSecrets = (value: unknown): void => {
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (/^(apiKey|key|token|accessToken|refreshToken|password)$/i.test(key) && typeof item === 'string' && item.length > 3) secrets.push(item);
    else collectSecrets(item);
  }
};
const sanitize = (value: unknown) => secrets.reduce((text, secret) => text.split(secret).join('[REDACTED]'), String(value)).slice(0, 1500);
let connection: Awaited<ReturnType<typeof adapter.openConnection>> | undefined;
try {
  const env: Record<string, string> = { OPENCODE_DISABLE_DEFAULT_PLUGINS: 'true' };
  for (const [key, leaf] of [
    ['XDG_CONFIG_HOME', 'config'],
    ['XDG_DATA_HOME', 'data'],
    ['XDG_CACHE_HOME', 'cache'],
    ['XDG_STATE_HOME', 'state'],
  ]) {
    env[key] = join(root, leaf);
    await mkdir(env[key], { recursive: true });
  }
  let config: Record<string, unknown> = { model: 'opencode/big-pickle' };
  if (!process.argv.includes('--anonymous')) {
    config = JSON.parse(await readFile(join(homedir(), '.config/opencode/opencode.json'), 'utf8'));
    collectSecrets(config);
    const authPath = join(homedir(), '.local/share/opencode/auth.json');
    collectSecrets(JSON.parse(await readFile(authPath, 'utf8')));
    await mkdir(join(env.XDG_DATA_HOME, 'opencode'), { recursive: true });
    await copyFile(authPath, join(env.XDG_DATA_HOME, 'opencode/auth.json'));
  }
  env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ ...config, mcp: {}, instructions: [], permission: { '*': 'deny', 'lilka_real_qa*': 'allow' }, plugin: [] });
  const serverFile = join(root, 'qa-ping-server.mjs');
  const serverSource = `
    import { Server } from ${JSON.stringify(import.meta.resolve('@modelcontextprotocol/sdk/server/index.js'))};
    import { StdioServerTransport } from ${JSON.stringify(import.meta.resolve('@modelcontextprotocol/sdk/server/stdio.js'))};
    import { ListToolsRequestSchema, CallToolRequestSchema } from ${JSON.stringify(import.meta.resolve('@modelcontextprotocol/sdk/types.js'))};
    import { appendFile } from 'node:fs/promises';
    const server = new Server({name:'lilka-real-qa',version:'1'}, {capabilities:{tools:{}}});
    server.setRequestHandler(ListToolsRequestSchema, async () => ({tools:[{name:'qa_ping',description:'Read-only validation ping. Returns LILKA_MCP_OK.',inputSchema:{type:'object',properties:{},additionalProperties:false}}]}));
    server.setRequestHandler(CallToolRequestSchema, async ({params}) => {
      if(params.name!=='qa_ping') throw new Error('Unknown QA tool');
      await appendFile(${JSON.stringify(proofFile)}, JSON.stringify({tool:'qa_ping',marker:'LILKA_MCP_OK'})+'\\n');
      return {content:[{type:'text',text:'LILKA_MCP_OK'}]};
    });
    await server.connect(new StdioServerTransport());
  `;
  await writeFile(serverFile, serverSource, { mode: 0o600 });
  const permittedMcps = [{ name: 'lilka_real_qa', transport: McpTransport.STDIO, command: process.execPath, args: [serverFile] }];
  const agent = {
    id: 'real-opencode-qa',
    name: 'Real OpenCode QA',
    type: 'acp',
    systemPrompt: 'Reply only to the prompt. Do not inspect files or run commands. Use only the qa_ping MCP tool when explicitly requested.',
    acpCommand: command,
    acpArgs: JSON.stringify(['acp', '--pure', '--cwd', root]),
    acpEnv: JSON.stringify(env),
    lilkaFreeRouting: free,
    acpOptions: null,
    toolCallPermissions: [],
  } as never;
  observations.push({
    version: spawnSync(command, ['--version'], { encoding: 'utf8', timeout: 15000 }).stdout?.trim(),
    mode: free ? 'lilka-free' : 'existing-config',
    personalMcpsDisabled: true,
  });
  const open = () => adapter.openConnection({ agent, workspaceCwd: root, permittedMcps, skills: [], abortSignal: AbortSignal.timeout(timeoutMs) });
  phase = 'discovery';
  connection = await open();
  const discovery = adapter.toDiscoveryResult(connection);
  observations.push({
    phase: 'discovery',
    ok: discovery.ok,
    selected: discovery.configOptions.map(({ id, currentValue }) => ({ id, currentValue })),
    freeOptions: discovery.configOptions.flatMap((option) => option.options?.filter((value) => /free/i.test(value.value)).map(({ value }) => value) ?? []),
  });
  let firstSucceeded = false;
  let succeeded = 0;
  for (let turn = 1; turn <= 2; turn++) {
    if (turn === 2 && !firstSucceeded) {
      observations.push({ turn, skipped: 'First inference failed; no healthy session to validate continuation.' });
      break;
    }
    phase = `turn-${turn}`;
    const started = Date.now();
    let text = '';
    const types: string[] = [];
    try {
      for await (const chunk of adapter.generateStream({
        agent,
        history: [],
        userPrompt: 'Reply exactly LILKA_QA_OK. Do not use tools or inspect files.',
        workspaceCwd: root,
        connection,
        keepAlive: true,
        abortSignal: AbortSignal.timeout(timeoutMs),
      })) {
        types.push(chunk.type);
        if (chunk.type === 'text-delta') text += chunk.text;
      }
      observations.push({ turn, durationMs: Date.now() - started, text: sanitize(text), types, transportAlive: adapter.toDiscoveryResult(connection).ok });
      firstSucceeded = text.includes('LILKA_QA_OK');
      if (firstSucceeded) succeeded++;
    } catch (error) {
      observations.push({ turn, durationMs: Date.now() - started, error: sanitize(error), types, transportAlive: adapter.toDiscoveryResult(connection).ok });
    }
  }
  if (succeeded !== 2) process.exitCode = 1;
  if (succeeded === 2) {
    phase = 'cancel-after-text';
    const controller = new AbortController();
    let partialText = '';
    let interrupted = false;
    try {
      for await (const chunk of adapter.generateStream({
        agent,
        history: [],
        userPrompt: 'Write a long numbered list from one to one hundred, one item per line. Do not use tools.',
        workspaceCwd: root,
        connection,
        keepAlive: true,
        abortSignal: AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]),
      })) {
        if (chunk.type === 'text-delta') {
          partialText += chunk.text;
          controller.abort(new DOMException('QA interruption after real text', 'AbortError'));
        }
      }
    } catch (error) {
      interrupted = partialText.length > 0 && controller.signal.aborted;
      observations.push({
        phase: 'cancel-after-text',
        interrupted,
        receivedTextLength: partialText.length,
        error: sanitize(error),
        transportAlive: adapter.toDiscoveryResult(connection).ok,
      });
    }
    if (!interrupted) process.exitCode = 1;
    await adapter.closeConnection(connection, { closeSession: true, killProcess: true }).catch(() => undefined);
    phase = 'resume-after-cancel';
    connection = await open();
    let resumed = '';
    for await (const chunk of adapter.generateStream({
      agent,
      history: [],
      userPrompt: 'Reply exactly LILKA_RESUME_OK. Do not use tools.',
      workspaceCwd: root,
      connection,
      keepAlive: true,
      abortSignal: AbortSignal.timeout(timeoutMs),
    }))
      if (chunk.type === 'text-delta') resumed += chunk.text;
    observations.push({ phase: 'resume-after-cancel', text: sanitize(resumed), transportAlive: adapter.toDiscoveryResult(connection).ok });
    if (!resumed.includes('LILKA_RESUME_OK')) process.exitCode = 1;
    phase = 'mcp-tool';
    let toolText = '';
    const types: string[] = [];
    for await (const chunk of adapter.generateStream({
      agent,
      history: [],
      userPrompt: 'Call MCP tool qa_ping exactly once with no arguments. Reply only with the returned marker.',
      workspaceCwd: root,
      connection,
      keepAlive: true,
      abortSignal: AbortSignal.timeout(timeoutMs),
    })) {
      types.push(chunk.type);
      if (chunk.type === 'text-delta') toolText += chunk.text;
    }
    const proof = await readFile(proofFile, 'utf8').catch(() => '');
    observations.push({
      phase: 'mcp-tool',
      text: sanitize(toolText),
      types,
      dispatcherProof: proof.trim().split('\n').filter(Boolean),
      transportAlive: adapter.toDiscoveryResult(connection).ok,
    });
    if (!toolText.includes('LILKA_MCP_OK') || !proof.includes('LILKA_MCP_OK')) process.exitCode = 1;
  } else observations.push({ phase: 'cancel-and-mcp', skipped: 'First two inference checks did not pass.' });
} catch (error) {
  process.exitCode = 1;
  observations.push({ phase, error: sanitize(error) });
} finally {
  if (connection) await adapter.closeConnection(connection, { closeSession: true, killProcess: true }).catch(() => undefined);
  const dispatcherProof = await readFile(proofFile, 'utf8').catch(() => '');
  observations.push({
    phase: 'mcp-dispatcher-proof',
    executed: dispatcherProof.includes('LILKA_MCP_OK'),
    calls: dispatcherProof.trim().split('\n').filter(Boolean),
  });
  const diagnostics = await readFile(join(root, 'data/opencode/log/opencode.log'), 'utf8').catch(() => '');
  const providerErrors = [
    ...new Set(
      diagnostics
        .split('\n')
        .filter((line) => line.includes('message="stream error"'))
        .map((line) => sanitize(line.match(/error\.error="([^"]*)"/)?.[1] ?? 'Provider stream error')),
    ),
  ];
  if (providerErrors.length) observations.push({ phase: 'provider-diagnostics', errors: providerErrors.slice(-3) });
  await rm(root, { recursive: true, force: true });
  const evidence = JSON.stringify({ observedAt: new Date().toISOString(), observations }, null, 2);
  if (output) {
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, evidence, { mode: 0o600 });
  }
  console.log(evidence);
}
