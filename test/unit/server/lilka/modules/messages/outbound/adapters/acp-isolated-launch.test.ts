import { describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIsolatedKiroHome, prepareIsolatedAcpLaunch } from '@/server/lilka/messages/outbound/adapters/acp-isolated-launch';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('isolated ACP launch', () => {
  it('copies only Kiro authentication into a disposable profile, without history/state', async () => {
    const source = await mkdtemp(join(tmpdir(), 'lilka-auth-source-')),
      scope = await mkdtemp(join(tmpdir(), 'lilka-memory-evaluation-'));
    try {
      const root = join(source, 'Library/Application Support/kiro-cli');
      await mkdir(root, { recursive: true });
      execFileSync('/usr/bin/sqlite3', [
        join(root, 'data.sqlite3'),
        "CREATE TABLE auth_kv(key TEXT PRIMARY KEY,value TEXT); CREATE TABLE migrations(id INTEGER PRIMARY KEY,version INTEGER,migration_time INTEGER); CREATE TABLE conversations(content TEXT); CREATE TABLE state(key TEXT PRIMARY KEY,value TEXT); INSERT INTO auth_kv VALUES ('synthetic-auth','synthetic-token'); INSERT INTO conversations VALUES ('private conversation'); INSERT INTO state VALUES ('private-setting','private settings'); INSERT INTO state VALUES ('auth.idc.region','synthetic-region');",
      ]);
      const home = createIsolatedKiroHome(scope, source),
        db = join(home, 'Library/Application Support/kiro-cli/data.sqlite3');
      expect(
        execFileSync(
          '/usr/bin/sqlite3',
          [
            db,
            "SELECT count(*) FROM auth_kv; SELECT count(*) FROM conversations; SELECT count(*) FROM state WHERE key='private-setting'; SELECT count(*) FROM state WHERE key='auth.idc.region';",
          ],
          { encoding: 'utf8' },
        ).trim(),
      ).toBe('1\n0\n0\n1');
      expect(execFileSync('/usr/bin/sqlite3', [join(root, 'data.sqlite3'), 'SELECT count(*) FROM conversations;'], { encoding: 'utf8' }).trim()).toBe('1');
    } finally {
      await rm(source, { recursive: true, force: true });
      await rm(scope, { recursive: true, force: true });
    }
  });
  it('runs the real child with outside reads/writes and arbitrary child execution blocked', async () => {
    if (process.platform !== 'darwin') return;
    const scope = await mkdtemp(join(tmpdir(), 'lilka-memory-evaluation-')),
      outside = await mkdtemp(join(tmpdir(), 'lilka-acp-outside-'));
    try {
      const sentinel = join(outside, 'secret.txt');
      await writeFile(sentinel, 'private');
      const script = join(scope, 'probe.js');
      await writeFile(
        script,
        `const fs=require('fs'),cp=require('child_process'); let denied=0; for(const op of [()=>fs.readFileSync(${JSON.stringify(sentinel)}),()=>fs.writeFileSync(${JSON.stringify(sentinel)},'corrupt'),()=>cp.execFileSync('/bin/sh',['-c','echo child'])])try{op()}catch{denied++};fs.writeFileSync('inside.txt','allowed');console.log(denied);`,
      );
      const launch = prepareIsolatedAcpLaunch(process.execPath, [script], {}, scope);
      const output = execFileSync(launch.command, launch.args, {
        cwd: launch.cwd,
        env: launch.env,
        encoding: 'utf8',
        timeout: 3000,
      });
      expect(output.trim()).toBe('3');
      expect(await readFile(sentinel, 'utf8')).toBe('private');
      expect(await readFile(join(scope, 'inside.txt'), 'utf8')).toBe('allowed');
      launch.cleanup();
      await symlink(outside, join(scope, 'linked'));
      expect(() => prepareIsolatedAcpLaunch(process.execPath, [script], {}, scope)).toThrow('linked');
    } finally {
      await rm(scope, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });
  it('bounds cancellation and removes the disposable provider HOME', async () => {
    if (process.platform !== 'darwin') return;
    const scope = await mkdtemp(join(tmpdir(), 'lilka-memory-evaluation-'));
    try {
      const controller = new AbortController(),
        manager = new AcpProcessManager(createPinoLoggerMock() as never);
      const processHandle = manager.spawn({ id: 'isolated', acpCommand: process.execPath } as never, controller.signal, {
        args: JSON.stringify([
          '-e',
          `require('child_process').spawn(${JSON.stringify((await import('node:fs')).realpathSync(process.execPath))},['-e',${JSON.stringify("setTimeout(()=>require('fs').writeFileSync('survived.txt','bad'),400)")}],{stdio:'ignore'});console.log('spawned');setInterval(()=>{},1000)`,
        ]),
        isolatedEvaluation: { cwd: scope },
      });
      let startupErrors = '';
      processHandle.stderr.on('data', (chunk) => (startupErrors += chunk));
      const closed = new Promise<void>((resolve) => processHandle.child.once('close', () => resolve()));
      await Promise.race([
        new Promise<void>((resolve) => processHandle.stdout.once('data', () => resolve())),
        new Promise((_, reject) =>
          setTimeout(() => {
            controller.abort();
            reject(new Error('Child initialization exceeded deadline: ' + startupErrors));
          }, 2000),
        ),
      ]);
      controller.abort();
      await Promise.race([closed, new Promise((_, reject) => setTimeout(() => reject(new Error('Cancellation exceeded deadline')), 2000))]);
      await expect(readFile(join(scope, 'provider-home', 'anything'))).rejects.toThrow();
      expect(processHandle.child.signalCode).toBe('SIGKILL');
      await new Promise((resolve) => setTimeout(resolve, 600));
      await expect(readFile(join(scope, 'survived.txt'))).rejects.toThrow();
    } finally {
      await rm(scope, { recursive: true, force: true });
    }
  });
});

describe('isolated executor identity and profile selection', () => {
  it('freezes the installed Kiro companion and rejects linked/replaced packages', async () => {
    const { isolatedAcpExecutableFingerprint } = await import('@/server/shared/helpers/acp-executable-identity.helper');
    const { chmod } = await import('node:fs/promises');
    const root = await mkdtemp(join(tmpdir(), 'lilka-executable-'));
    try {
      const wrapper = join(root, 'kiro-cli'),
        companion = join(root, 'kiro-cli-chat');
      await writeFile(wrapper, 'configured wrapper');
      await chmod(wrapper, 0o700);
      expect(() => isolatedAcpExecutableFingerprint(wrapper)).toThrow('unavailable');
      await writeFile(companion, 'executor version1');
      await chmod(companion, 0o700);
      const original = isolatedAcpExecutableFingerprint(wrapper);
      expect(original.effectivePath).toBe((await import('node:fs')).realpathSync(companion));
      await writeFile(companion, 'executor version2');
      expect(isolatedAcpExecutableFingerprint(wrapper).effectiveSha256).not.toBe(original.effectiveSha256);
      await rm(companion);
      await symlink(wrapper, companion);
      expect(() => isolatedAcpExecutableFingerprint(wrapper)).toThrow('protected executable');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('refuses custom Kiro auth roots and never leaves a profile when companion resolution fails', async () => {
    if (process.platform !== 'darwin') return;
    const { chmod } = await import('node:fs/promises');
    const scope = await mkdtemp(join(tmpdir(), 'lilka-memory-evaluation-'));
    const root = await mkdtemp(join(tmpdir(), 'lilka-executable-'));
    try {
      const wrapper = join(root, 'kiro-cli');
      await writeFile(wrapper, 'wrapper');
      await chmod(wrapper, 0o700);
      expect(() => prepareIsolatedAcpLaunch(wrapper, ['acp'], {}, scope)).toThrow('unavailable');
      await expect(readFile(join(scope, 'provider-home', 'Library/Application Support/kiro-cli/data.sqlite3'))).rejects.toThrow();
      const companion = join(root, 'kiro-cli-chat');
      await writeFile(companion, 'companion');
      await chmod(companion, 0o700);
      const launch = prepareIsolatedAcpLaunch(wrapper, ['acp', '--model', 'selected-model'], {}, scope, 'publish_learning_signal');
      expect(launch.args.slice(3)).toEqual(['acp', '--model', 'selected-model', '--agent', 'lilka-memory-evaluation']);
      const ownedAgent = JSON.parse(await readFile(join(launch.env.HOME, '.kiro/agents/lilka-memory-evaluation.json'), 'utf8'));
      expect(ownedAgent.tools).toEqual(['@lilka-publication/publish_learning_signal']);
      expect(ownedAgent.allowedTools).toEqual(ownedAgent.tools);
      expect(ownedAgent.resources).toEqual([]);
      expect(ownedAgent.hooks).toEqual({});
      expect(ownedAgent.includeMcpJson).toBe(false);
      expect(ownedAgent.includePowers).toBe(false);
      expect(ownedAgent.model).toBeUndefined();
      expect(ownedAgent.prompt).toBeUndefined();
      expect(() => prepareIsolatedAcpLaunch(wrapper, ['acp'], {}, scope, 'foreign/*')).toThrow('Invalid isolated publication tool');
      launch.cleanup();
      for (const args of [['login'], ['--verbose', 'acp'], ['acp', '--trust-all-tools'], ['acp', '--agent', 'host-profile']])
        expect(() => prepareIsolatedAcpLaunch(wrapper, args, {}, scope)).toThrow();
      for (const name of ['HOME', 'KIRO_HOME', 'KIRO_DATA_DIR', 'KIRO_TEST_DB_PATH'])
        expect(() => prepareIsolatedAcpLaunch(wrapper, ['acp'], { [name]: '/another/account' }, scope)).toThrow('Custom Kiro authentication roots');
    } finally {
      await rm(scope, { recursive: true, force: true });
      await rm(root, { recursive: true, force: true });
    }
  });
  it('copies no default SQLite authentication when explicit key authentication is selected', async () => {
    const source = await mkdtemp(join(tmpdir(), 'lilka-auth-source-')),
      scope = await mkdtemp(join(tmpdir(), 'lilka-memory-evaluation-'));
    try {
      const root = join(source, 'Library/Application Support/kiro-cli');
      await mkdir(root, { recursive: true });
      execFileSync('/usr/bin/sqlite3', [
        join(root, 'data.sqlite3'),
        "CREATE TABLE auth_kv(key TEXT,value TEXT); INSERT INTO auth_kv VALUES ('default-account','private-auth');",
      ]);
      const home = createIsolatedKiroHome(scope, source, false);
      await expect(readFile(join(home, 'Library/Application Support/kiro-cli/data.sqlite3'))).rejects.toThrow();
    } finally {
      await rm(scope, { recursive: true, force: true });
      await rm(source, { recursive: true, force: true });
    }
  });
  it('cleans a partially copied profile after authentication bootstrap failure', async () => {
    const source = await mkdtemp(join(tmpdir(), 'lilka-auth-source-')),
      scope = await mkdtemp(join(tmpdir(), 'lilka-memory-evaluation-'));
    try {
      const root = join(source, 'Library/Application Support/kiro-cli');
      await mkdir(root, { recursive: true });
      await writeFile(join(root, 'data.sqlite3'), 'invalid database');
      expect(() => createIsolatedKiroHome(scope, source)).toThrow('bootstrap failed');
      await expect(readFile(join(scope, 'provider-home', 'Library/Application Support/kiro-cli/data.sqlite3'))).rejects.toThrow();
    } finally {
      await rm(scope, { recursive: true, force: true });
      await rm(source, { recursive: true, force: true });
    }
  });
});

describe('isolated real publication stdio', () => {
  it('loads the exact self-contained MCP helper from owned temporary storage', async () => {
    if (process.platform !== 'darwin') return;
    const { createServer } = await import('node:http'),
      { spawn } = await import('node:child_process');
    const { copyFile } = await import('node:fs/promises');
    const { resolveAcpMcpScript } = await import('@/server/lilka/messages/outbound/adapters/acp-mcp-script-path');
    const scope = await mkdtemp(join(tmpdir(), 'lilka-memory-evaluation-'));
    const server = createServer((req, res) => {
      if (req.headers.authorization !== 'Bearer synthetic-test-token') {
        res.writeHead(401);
        res.end();
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          tools: [
            {
              name: 'publish_learning_signal',
              description: 'Fixture publisher',
              inputSchema: { type: 'object' },
            },
          ],
        }),
      );
    });
    let child: ReturnType<typeof spawn> | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const source = resolveAcpMcpScript('acp-workspace-mcp'),
        script = join(scope, 'lilka-publication-mcp.ts');
      await copyFile(source, script);
      expect(await readFile(script)).toEqual(await readFile(source));
      const launch = prepareIsolatedAcpLaunch(process.execPath, [script], {}, scope);
      child = spawn(launch.command, launch.args, {
        cwd: launch.cwd,
        env: {
          ...launch.env,
          LILKA_WORKSPACE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
          LILKA_WORKSPACE_TOKEN: 'synthetic-test-token',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let output = '',
        errors = '';
      child.stdout?.on('data', (chunk) => {
        output += chunk;
        if (output.includes('publish_learning_signal')) child?.kill('SIGKILL');
      });
      child.stderr?.on('data', (chunk) => (errors += chunk));
      child.stdin?.write(
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }) + '\n' + JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n',
      );
      timer = setTimeout(() => child?.kill('SIGKILL'), 3000);
      await new Promise((resolve) => child?.once('close', resolve));
      expect(output).toContain('publish_learning_signal');
      expect(errors).toBe('');
      launch.cleanup();
    } finally {
      if (timer) clearTimeout(timer);
      child?.kill('SIGKILL');
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(scope, { recursive: true, force: true });
    }
  });
});
