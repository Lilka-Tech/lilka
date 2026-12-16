import { describe, expect, it } from 'bun:test';
import { realpathSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const buildAdapter = () => new BashAdapter(createPinoLoggerMock() as never);

describe('BashAdapter.validateCommand', () => {
  it('accepts every allow-listed executable', () => {
    const adapter = buildAdapter();
    for (const cmd of BashAdapter.ALLOWED_COMMANDS) {
      expect(() => adapter.validateCommand(`${cmd} --help`)).not.toThrow();
    }
  });

  it('rejects an executable outside the allow list', () => {
    const adapter = buildAdapter();
    expect(() => adapter.validateCommand('curl https://example.com')).toThrow(/not allowed/);
  });

  it('rejects commands longer than MAX_COMMAND_LENGTH', () => {
    const adapter = buildAdapter();
    const long = `ls ${'a'.repeat(BashAdapter.MAX_COMMAND_LENGTH)}`;
    expect(() => adapter.validateCommand(long)).toThrow(/maximum length/);
  });

  it.each([
    'git log; rm -rf /',
    'git status && cat /etc/passwd',
    'git log | sh',
    'git log `whoami`',
    'git log $(whoami)',
    'find . -name "*" -exec rm -rf {} \\;',
    'grep foo > /dev/null',
  ])('rejects dangerous pattern in "%s"', (command) => {
    const adapter = buildAdapter();
    expect(() => adapter.validateCommand(command)).toThrow(/dangerous pattern/);
  });
});

describe('BashAdapter.runBash', () => {
  it('executes an allow-listed command and returns real stdout', async () => {
    const adapter = buildAdapter();
    const output = await adapter.runBash('node -e "console.log(\'lilka-bash-adapter-ok\')"');
    expect(output.trim()).toBe('lilka-bash-adapter-ok');
  });

  it('throws a wrapped, redacted error when the process exits non-zero', async () => {
    const adapter = buildAdapter();
    await expect(adapter.runBash('cat /no/such/file/lilka-bash-adapter-test')).rejects.toThrow(/Command failed/);
  });

  it('rejects a disallowed executable without spawning a process', async () => {
    const adapter = buildAdapter();
    await expect(adapter.runBash('curl https://example.com')).rejects.toThrow(/not allowed/);
  });

  it('rejects malformed quoting', async () => {
    const adapter = buildAdapter();
    await expect(adapter.runBash('git log "unterminated')).rejects.toThrow(/Malformed command/);
  });

  it('redacts secret-shaped values from the thrown error message', async () => {
    const adapter = buildAdapter();
    const secret = `sk-${'a'.repeat(20)}`;
    await expect(adapter.runBash(`cat /no/such/file/${secret}`)).rejects.not.toThrow(new RegExp(secret));
  });

  it('executes the command inside the provided cwd', async () => {
    const adapter = buildAdapter();
    const dir = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-bash-cwd-')));
    const output = await adapter.runBash('node -e "console.log(process.cwd())"', undefined, undefined, dir);
    expect(output.trim()).toBe(dir);
  });
});

describe('BashAdapter.runBashWithArgs', () => {
  it('executes an allow-listed command with args passed verbatim (no tokenizing)', async () => {
    const adapter = buildAdapter();
    const output = await adapter.runBashWithArgs('node', ['-e', "console.log('lilka-bash-adapter-args-ok')"]);
    expect(output.trim()).toBe('lilka-bash-adapter-args-ok');
  });

  it('rejects a disallowed executable', async () => {
    const adapter = buildAdapter();
    await expect(adapter.runBashWithArgs('curl', ['https://example.com'])).rejects.toThrow(/not allowed/);
  });

  it('throws a wrapped error when the process exits non-zero', async () => {
    const adapter = buildAdapter();
    await expect(adapter.runBashWithArgs('cat', ['/no/such/file/lilka-bash-adapter-test'])).rejects.toThrow(/Command failed/);
  });

  it('executes the command inside the provided cwd', async () => {
    const adapter = buildAdapter();
    const dir = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-bash-cwd-')));
    const output = await adapter.runBashWithArgs('node', ['-e', 'console.log(process.cwd())'], undefined, undefined, dir);
    expect(output.trim()).toBe(dir);
  });
});
