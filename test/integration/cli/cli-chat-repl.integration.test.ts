import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { formatChatHelp, runChatCommand } from '@/cli/commands/chat';
import { TerminalStreamRenderer } from '@/cli/output/terminal-renderer';
import { CliInteractivePromptService, parseSlashCommand } from '@/cli/services/cli-interactive-prompt.service';
import type { CliGlobalOptions } from '@/cli/types';
import type { AcpUserPrompt } from '@/server/shared/types/acp-user-prompt.type';
import { type ModelScenario, startModelFixture } from '../../fixtures/model-http';

const AMBIENT_ENV_KEYS = [
  'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY',
  'DEEPSEEK_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'OPENROUTER_API_KEY',
  'LILKA_DATA_DIR',
  'LILKA_DATABASE_PATH',
  'LILKA_AGENTS_HOME',
  'LILKA_LOG_LEVEL',
  'LILKA_HEADLESS',
  'NO_COLOR',
] as const;

const savedAmbientEnv = new Map<string, string | undefined>();
const tempDirs: string[] = [];
const activeFixtures: Array<{ close: () => Promise<void> }> = [];

function createDefaultGlobalOptions(overrides: Partial<CliGlobalOptions> = {}): CliGlobalOptions {
  return {
    ephemeral: false,
    noHooks: true,
    unrestrictedFs: false,
    quiet: false,
    output: 'text',
    help: false,
    version: false,
    ...overrides,
  };
}

function createMemoryIo(isTTY = false) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();

  let stdoutText = '';
  let stderrText = '';
  stdout.on('data', (chunk: Buffer | string) => {
    stdoutText += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  });
  stderr.on('data', (chunk: Buffer | string) => {
    stderrText += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  });

  return {
    stdin,
    stdout,
    stderr,
    isTTY,
    getStdout: () => stdoutText,
    getStderr: () => stderrText,
  };
}

async function waitForOutput(getter: () => string, substring: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (getter().includes(substring)) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for output containing ${JSON.stringify(substring)}. Actual output:\n${getter()}`);
}

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

beforeEach(() => {
  savedAmbientEnv.clear();
  for (const key of AMBIENT_ENV_KEYS) {
    savedAmbientEnv.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(async () => {
  for (const fixture of activeFixtures.splice(0)) {
    await fixture.close().catch(() => undefined);
  }
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  for (const [key, value] of savedAmbientEnv.entries()) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('Interactive Developer CLI REPL (lilka chat)', () => {
  it('runs a multi-turn REPL session (turn 1 -> /trace -> turn 2 -> /exit) reusing the same conversationId and streaming tool blocks', async () => {
    const workspace = await createTempDir('lilka-chat-t1-');
    await writeFile(join(workspace, 'hello.txt'), 'hello from repl workspace', 'utf8');
    const traceOut = join(workspace, 'artifacts', 'chat-trace.json');

    let turn2SawTurn1History = false;

    const scenario: ModelScenario = {
      id: 'cli-chat-multi-turn',
      model: 'fixture-chat-model',
      turns: [
        {
          id: 'turn-1-tool-call',
          expect: { model: 'fixture-chat-model', validate: () => undefined },
          chunks: [
            { reasoning: 'Inspecting hello.txt first.' },
            {
              toolCall: {
                index: 0,
                id: 'call_read_hello',
                name: 'execute_tools',
                arguments: JSON.stringify({ name: 'file_read', arguments: { path: 'hello.txt' } }),
              },
            },
          ],
          finishReason: 'tool_calls',
          usage: { prompt_tokens: 110, completion_tokens: 22, total_tokens: 132 },
        },
        {
          id: 'turn-1-answer',
          expect: {
            model: 'fixture-chat-model',
            validate: (request) => {
              const lastTool = request.messages.findLast((msg) => msg.role === 'tool');
              const serialized = typeof lastTool?.content === 'string' ? lastTool.content : JSON.stringify(lastTool?.content ?? '');
              expect(serialized).toContain('hello from repl workspace');
            },
          },
          chunks: [{ text: 'I read hello.txt: ' }, { text: 'hello from repl workspace.' }],
          finishReason: 'stop',
          usage: { prompt_tokens: 160, completion_tokens: 18, total_tokens: 178 },
        },
        {
          id: 'turn-2-followup',
          expect: {
            model: 'fixture-chat-model',
            validate: (request) => {
              const serialized = JSON.stringify(request.messages);
              turn2SawTurn1History = serialized.includes('Read hello.txt') && serialized.includes('hello from repl workspace.');
            },
          },
          chunks: [{ text: 'Yes, we just read hello.txt in this conversation.' }],
          finishReason: 'stop',
          usage: { prompt_tokens: 210, completion_tokens: 14, total_tokens: 224 },
        },
      ],
    };

    const fixture = await startModelFixture({ scenario });
    activeFixtures.push(fixture);

    const io = createMemoryIo(false);
    io.stdin.write('Read hello.txt\n/trace\nRemind me what we read\n/exit\n');
    io.stdin.end();

    const exitCode = await runChatCommand(
      [
        '--cwd',
        workspace,
        '--ephemeral',
        '--no-hooks',
        '--provider',
        'custom',
        '--base-url',
        fixture.baseUrl,
        '--api-key',
        fixture.apiKey,
        '--model',
        'fixture-chat-model',
        '--trace-out',
        traceOut,
      ],
      createDefaultGlobalOptions({ ephemeral: true, noHooks: true }),
      io,
    );

    expect(exitCode).toBe(0);
    expect(turn2SawTurn1History).toBe(true);
    fixture.assertComplete();

    const stdout = io.getStdout();
    // Non-TTY output must contain zero ANSI escape codes
    expect(stdout).not.toContain('\x1b[');
    // Reasoning indicator, tool call header, tool result summary, streamed text, footer, and /trace output
    expect(stdout).toContain('[thinking...]');
    expect(stdout).toContain('▸ tool execute_tools(');
    expect(stdout).toContain('✓ execute_tools (');
    expect(stdout).toContain('I read hello.txt: hello from repl workspace.');
    expect(stdout).toContain('Last turn trace:');
    expect(stdout).toContain('tools: calls=1 errors=0');
    expect(stdout).toContain('Yes, we just read hello.txt in this conversation.');
    expect(stdout).toContain('model: fixture-chat-model | in:');

    const tracePayload = JSON.parse(await readFile(traceOut, 'utf8')) as {
      kind: string;
      conversationId: string;
      turnCount: number;
      turns: Array<{ conversationId: string; finalText: string }>;
    };
    expect(tracePayload.kind).toBe('chat-repl');
    expect(tracePayload.turnCount).toBe(2);
    expect(tracePayload.turns).toHaveLength(2);
    expect(tracePayload.turns[0].conversationId).toBeTruthy();
    expect(tracePayload.turns[1].conversationId).toBe(tracePayload.turns[0].conversationId);
    expect(tracePayload.conversationId).toBe(tracePayload.turns[0].conversationId);
  }, 60_000);

  it('resumes an existing conversation across a second runChatCommand invocation with --continue <conversationId>', async () => {
    const workspace = await createTempDir('lilka-chat-t2-ws-');
    const stateDir = await createTempDir('lilka-chat-t2-state-');
    const dataDir = join(stateDir, 'data');
    const agentsHome = join(stateDir, 'agents');

    let resumedRequestIncludedFirstTurn = false;

    const scenario: ModelScenario = {
      id: 'cli-chat-continue',
      model: 'fixture-chat-model',
      turns: [
        {
          id: 'session-1-turn-1',
          expect: { model: 'fixture-chat-model', validate: () => undefined },
          chunks: [{ text: 'Remembered secret token ALPHA-99.' }],
          finishReason: 'stop',
          usage: { prompt_tokens: 45, completion_tokens: 9, total_tokens: 54 },
        },
        {
          id: 'session-2-turn-1',
          expect: {
            model: 'fixture-chat-model',
            validate: (request) => {
              const serialized = JSON.stringify(request.messages);
              resumedRequestIncludedFirstTurn = serialized.includes('Remember ALPHA-99') && serialized.includes('Remembered secret token ALPHA-99.');
            },
          },
          chunks: [{ text: 'The remembered token is ALPHA-99.' }],
          finishReason: 'stop',
          usage: { prompt_tokens: 72, completion_tokens: 11, total_tokens: 83 },
        },
      ],
    };

    const fixture = await startModelFixture({ scenario });
    activeFixtures.push(fixture);

    // First session creates the conversation and prints conversationId via /history
    const io1 = createMemoryIo(false);
    io1.stdin.write('Remember ALPHA-99\n/history\n/exit\n');
    io1.stdin.end();

    const exit1 = await runChatCommand(
      [
        '--cwd',
        workspace,
        '--data-dir',
        dataDir,
        '--agents-home',
        agentsHome,
        '--no-hooks',
        '--provider',
        'custom',
        '--base-url',
        fixture.baseUrl,
        '--api-key',
        fixture.apiKey,
        '--model',
        'fixture-chat-model',
      ],
      createDefaultGlobalOptions({ dataDir, agentsHome, noHooks: true }),
      io1,
    );

    expect(exit1).toBe(0);
    const convMatch = /Conversation:\s+([0-9a-f-]{36})/i.exec(io1.getStdout());
    expect(convMatch?.[1]).toBeTruthy();
    const conversationId = convMatch![1];

    // Second session resumes the exact conversationId via --continue <conversationId> and exits cleanly on EOF
    const io2 = createMemoryIo(false);
    io2.stdin.write('What token did I ask you to remember?\n/history\n');
    io2.stdin.end();

    const exit2 = await runChatCommand(
      [
        '--cwd',
        workspace,
        '--data-dir',
        dataDir,
        '--agents-home',
        agentsHome,
        '--no-hooks',
        '--continue',
        conversationId,
        '--provider',
        'custom',
        '--base-url',
        fixture.baseUrl,
        '--api-key',
        fixture.apiKey,
        '--model',
        'fixture-chat-model',
      ],
      createDefaultGlobalOptions({ dataDir, agentsHome, noHooks: true }),
      io2,
    );

    expect(exit2).toBe(0);
    expect(resumedRequestIncludedFirstTurn).toBe(true);
    fixture.assertComplete();

    const stdout2 = io2.getStdout();
    expect(stdout2).toContain(`Resumed conversation ${conversationId}`);
    expect(stdout2).toContain('The remembered token is ALPHA-99.');
    expect(stdout2).toContain(`Conversation: ${conversationId}`);
    expect(stdout2).toContain('Turns: 2');
  }, 60_000);

  it('handles slash commands (/help, /new, /history, /exit) and cancels an active slow run cleanly on SIGINT without crashing the REPL', async () => {
    const workspace = await createTempDir('lilka-chat-t3-');

    const scenario: ModelScenario = {
      id: 'cli-chat-slash-and-cancel',
      model: 'fixture-chat-model',
      turns: [
        {
          id: 'slow-turn',
          expect: { model: 'fixture-chat-model', validate: () => undefined },
          chunks: [{ text: 'Starting slow response...' }, { delayMs: 15_000 }, { text: 'should never arrive' }],
          finishReason: 'stop',
          expectedOutcome: 'cancelled',
        },
        {
          id: 'after-new-turn',
          expect: {
            model: 'fixture-chat-model',
            validate: (request) => {
              const serialized = JSON.stringify(request.messages);
              expect(serialized).not.toContain('Trigger slow turn');
            },
          },
          chunks: [{ text: 'Fresh conversation works after cancel and /new.' }],
          finishReason: 'stop',
          usage: { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 },
        },
      ],
    };

    const fixture = await startModelFixture({ scenario });
    activeFixtures.push(fixture);

    const io = createMemoryIo(false);

    const runPromise = runChatCommand(
      [
        '--cwd',
        workspace,
        '--ephemeral',
        '--no-hooks',
        '--provider',
        'custom',
        '--base-url',
        fixture.baseUrl,
        '--api-key',
        fixture.apiKey,
        '--model',
        'fixture-chat-model',
      ],
      createDefaultGlobalOptions({ ephemeral: true, noHooks: true }),
      io,
    );

    // Wait for REPL banner, then exercise /help and /history before any turn
    await waitForOutput(io.getStdout, 'Lilka chat —');
    io.stdin.write('/help\n/history\n');
    await waitForOutput(io.getStdout, 'Conversation: (none — not started yet)');

    // Start slow turn and wait until loopback fixture accepts the HTTP request
    io.stdin.write('Trigger slow turn\n');
    await fixture.waitForEvent((event) => event.type === 'accepted' && event.turnId === 'slow-turn', { timeoutMs: 15_000 });
    await waitForOutput(io.getStdout, 'Starting slow response...');

    // Send SIGINT to cancel ONLY the active run, keeping the REPL alive
    process.emit('SIGINT', 'SIGINT');
    await waitForOutput(io.getStdout, '[cancelled |');

    // Now exercise /history (shows conversation created), /new (resets conversation), a fresh turn, and /exit
    io.stdin.write('/history\n/new\n/history\nRun fresh prompt\n/exit\n');
    io.stdin.end();

    const exitCode = await runPromise;
    expect(exitCode).toBe(0);
    fixture.assertComplete();

    const stdout = io.getStdout();
    expect(stdout).toContain('REPL commands:');
    expect(stdout).toContain('/help');
    expect(stdout).toContain('/new');
    expect(stdout).toContain('/history');
    expect(stdout).toContain('/exit, /quit');
    expect(stdout).toContain('Started a new conversation.');
    expect(stdout).toContain('Fresh conversation works after cancel and /new.');
    expect(stdout).not.toContain('should never arrive');
  }, 60_000);

  it('supports TTY formatting, NO_COLOR opt-out, multiline input, slash parsing, and interactive confirmation prompts', async () => {
    // 1. TerminalStreamRenderer TTY ANSI + NO_COLOR
    const ttyOut = new PassThrough();
    let ttyText = '';
    ttyOut.on('data', (chunk: Buffer | string) => {
      ttyText += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    });

    const ttyRenderer = new TerminalStreamRenderer({
      stdout: ttyOut,
      isTTY: true,
      showReasoning: true,
      env: {},
    });
    expect(ttyRenderer.colorEnabled).toBe(true);
    ttyRenderer.resetTurn({ model: 'demo-model' });
    ttyRenderer.onChunk({ type: 'reasoning-delta', text: 'step 1', eventIndex: 0 });
    ttyRenderer.onChunk({ type: 'text-delta', text: '## Heading\n```ts\nconst x = 1;\n```\n', eventIndex: 1 });
    ttyRenderer.onChunk({ type: 'tool-call', toolCallId: 'tc1', toolName: 'bash', input: { cmd: 'ls' }, eventIndex: 2 });
    ttyRenderer.onChunk({ type: 'tool-error', toolCallId: 'tc1', toolName: 'bash', error: 'permission denied', eventIndex: 3 });
    ttyRenderer.renderTurnFooter({
      usage: { inputTokens: 10, cachedInputTokens: 4, outputTokens: 6, reasoningTokens: 2, totalTokens: 16 },
      durationMs: 25,
    });

    expect(ttyText).toContain('\x1b[');
    const plainTtyText = stripVTControlCharacters(ttyText);
    expect(plainTtyText).toContain('[thinking] step 1');
    expect(plainTtyText).toContain('## Heading');
    expect(plainTtyText).toContain('const x = 1;');
    expect(plainTtyText).toContain('▸ tool bash(cmd="ls")');
    expect(plainTtyText).toContain('✗ bash: permission denied');
    expect(plainTtyText).toContain('[model: demo-model | in: 10 | cached: 4 | out: 6 | 25ms]');

    const noColorOut = new PassThrough();
    let noColorText = '';
    noColorOut.on('data', (chunk: Buffer | string) => {
      noColorText += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    });
    const noColorRenderer = new TerminalStreamRenderer({
      stdout: noColorOut,
      isTTY: true,
      env: { NO_COLOR: '1' },
    });
    expect(noColorRenderer.colorEnabled).toBe(false);
    noColorRenderer.onChunk({ type: 'text-delta', text: '# Plain Heading\n', eventIndex: 0 });
    noColorRenderer.renderTurnFooter({ model: 'm1', durationMs: 5 });
    expect(noColorText).not.toContain('\x1b[');

    // 2. Slash command parser
    expect(parseSlashCommand('/model openai/gpt-4o')).toEqual({ kind: 'model', provider: 'openai', model: 'gpt-4o', raw: 'openai/gpt-4o' });
    expect(parseSlashCommand('/agent reviewer')).toEqual({ kind: 'agent', target: 'reviewer' });
    expect(parseSlashCommand('/clear')).toEqual({ kind: 'new' });
    expect(parseSlashCommand('/quit')).toEqual({ kind: 'exit' });
    expect(parseSlashCommand('hello world')).toBeNull();

    // 3. Multiline input (backslash + /paste) and interactive ACP & closed-checkpoint prompts
    const io = createMemoryIo(false);
    const promptService = new CliInteractivePromptService({
      stdin: io.stdin,
      stdout: io.stdout,
      stderr: io.stderr,
      isTTY: false,
      env: {},
    });

    io.stdin.write('line one \\\nline two\n/paste\npasted a\npasted b\n/end\n2\napproved\ny\n');
    io.stdin.end();

    const turn1 = await promptService.readTurnInput();
    expect(turn1).toEqual({ kind: 'prompt', text: 'line one \nline two' });

    const turn2 = await promptService.readTurnInput();
    expect(turn2).toEqual({ kind: 'prompt', text: 'pasted a\npasted b' });

    const acpPrompt: AcpUserPrompt = {
      requestId: 'run-1:1',
      title: 'Confirm deployment target',
      method: 'cursor/ask_question',
      questions: [
        {
          id: 'env',
          prompt: 'Which environment?',
          allowMultiple: false,
          options: [
            { id: 'dev', label: 'Development' },
            { id: 'staging', label: 'Staging' },
          ],
        },
      ],
    };
    const acpResponse = await promptService.promptAcpUserPrompt(acpPrompt);
    expect(acpResponse).toEqual({
      outcome: 'answered',
      answers: [{ questionId: 'env', selectedOptionIds: ['staging'] }],
    });

    const closedValues = await promptService.promptClosedInput({
      requestId: 'cp-1',
      version: 1,
      schema: {
        type: 'object',
        required: ['note', 'proceed'],
        properties: {
          note: { type: 'string', title: 'Approval note' },
          proceed: { type: 'boolean', title: 'Proceed?' },
        },
      },
    });
    expect(closedValues).toEqual({ note: 'approved', proceed: true });

    promptService.close();

    // 3b. Headless mode auto-declines/cancels interactive prompts without reading stdin
    const headlessIo = createMemoryIo(false);
    const headlessPrompt = new CliInteractivePromptService({
      stdin: headlessIo.stdin,
      stdout: headlessIo.stdout,
      stderr: headlessIo.stderr,
      isTTY: false,
      env: { LILKA_HEADLESS: 'true' },
    });
    expect(await headlessPrompt.promptAcpUserPrompt(acpPrompt)).toEqual({ outcome: 'cancelled', reason: 'headless' });
    expect(await headlessPrompt.promptClosedInput({ requestId: 'cp-2', version: 1, schema: {} })).toBeNull();
    headlessPrompt.close();

    // 4. Help output check
    const help = formatChatHelp();
    expect(help).toContain('Usage: lilka chat [options]');
    expect(help).toContain('--continue [conversationId]');
    expect(help).toContain('--show-reasoning');
  });
});
