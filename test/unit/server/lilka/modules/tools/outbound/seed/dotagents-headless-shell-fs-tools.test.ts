import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FILESYSTEM_SHARED, FILESYSTEM_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-filesystem-tools.data';
import { GIT_SHARED, GIT_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-git-tools.data';
import { SHELL_SHARED, SHELL_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-shell-tools.data';

type ShellModule = {
  resolveShell: () => string;
  run: (
    command: string,
    cwd: string,
    timeoutMs?: number,
  ) => Promise<{
    output: string;
    stdout?: string;
    stderr?: string;
    exitCode: number | null;
    signal: string | null;
    timedOut: boolean;
    truncated?: boolean;
    fullOutputPath?: string;
  }>;
};

type GitModule = {
  runGit: (
    cwd: string,
    args: string[],
    timeoutMs?: number,
  ) => Promise<{
    output: string;
    stdout?: string;
    stderr?: string;
    exitCode: number | null;
    signal: string | null;
    timedOut: boolean;
    truncated?: boolean;
    fullOutputPath?: string;
  }>;
};

type FsModule = {
  resolveAgentsHome: () => string;
  isUnrestrictedFsEnabled: () => boolean;
  readablePath: (input: string, context: { projectRoot?: string | null }) => Promise<string>;
  writablePath: (input: string, context: { projectRoot?: string | null }) => Promise<string>;
};

describe('1.12 — dotagents shell & filesystem tool shared helpers', () => {
  let moduleDir: string;
  let shellMod: ShellModule;
  let gitMod: GitModule;
  let fsMod: FsModule;
  const tempDirs: string[] = [];

  const originalShell = process.env.SHELL;
  const originalAgentsHome = process.env.LILKA_AGENTS_HOME;
  const originalUnrestricted = process.env.LILKA_CLI_UNRESTRICTED_FS;

  beforeAll(async () => {
    moduleDir = await mkdtemp(join(tmpdir(), 'lilka-seed-shared-mod-'));
    const shellPath = join(moduleDir, '_shell.ts');
    const gitPath = join(moduleDir, '_git.ts');
    const fsPath = join(moduleDir, '_workspace.ts');
    await writeFile(shellPath, SHELL_SHARED, 'utf8');
    await writeFile(gitPath, GIT_SHARED, 'utf8');
    await writeFile(fsPath, FILESYSTEM_SHARED, 'utf8');
    shellMod = (await import(pathToFileURL(shellPath).href)) as ShellModule;
    gitMod = (await import(pathToFileURL(gitPath).href)) as GitModule;
    fsMod = (await import(pathToFileURL(fsPath).href)) as FsModule;
  });

  afterEach(async () => {
    if (originalShell === undefined) delete process.env.SHELL;
    else process.env.SHELL = originalShell;
    if (originalAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = originalAgentsHome;
    if (originalUnrestricted === undefined) delete process.env.LILKA_CLI_UNRESTRICTED_FS;
    else process.env.LILKA_CLI_UNRESTRICTED_FS = originalUnrestricted;
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  afterAll(async () => {
    await rm(moduleDir, { recursive: true, force: true });
  });

  describe('SHELL_SHARED resolveShell & run', () => {
    it('uses process.env.SHELL when set', () => {
      process.env.SHELL = '/usr/local/bin/custom-shell';
      expect(shellMod.resolveShell()).toBe('/usr/local/bin/custom-shell');
    });

    it('prefers /bin/bash when SHELL is unset on non-Windows and /bin/bash exists', async () => {
      delete process.env.SHELL;
      const expected = process.platform === 'win32' ? 'cmd.exe' : existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
      expect(shellMod.resolveShell()).toBe(expected);

      if (process.platform !== 'win32' && existsSync('/bin/bash')) {
        const cwd = await mkdtemp(join(tmpdir(), 'lilka-shell-bash-'));
        tempDirs.push(cwd);
        const result = await shellMod.run('printf "%s" "$BASH_VERSION"', cwd);
        expect(result.exitCode).toBe(0);
        expect(result.output.trim().length).toBeGreaterThan(0);
      }
    });
    it('kills spawned subshell process groups cleanly on timeout without hanging on escaped child FDs (G8)', async () => {
      if (process.platform === 'win32') return;
      const cwd = await mkdtemp(join(tmpdir(), 'lilka-shell-g8-timeout-'));
      tempDirs.push(cwd);
      const pidFile = join(cwd, 'child.pid');

      const startedAt = Date.now();
      const result = await shellMod.run(`sleep 60 & echo $! > "${pidFile}"; wait`, cwd, 1_000);
      const elapsedMs = Date.now() - startedAt;

      expect(result.timedOut).toBe(true);
      expect(elapsedMs).toBeLessThan(4_000);

      const childPid = Number((await readFile(pidFile, 'utf8')).trim());
      expect(Number.isInteger(childPid) && childPid > 0).toBe(true);

      // Process group SIGKILL must have terminated the background sleep grandchild too.
      let stillAlive = false;
      try {
        process.kill(childPid, 0);
        stillAlive = true;
      } catch (error) {
        expect((error as NodeJS.ErrnoException).code).toBe('ESRCH');
      }
      if (stillAlive) {
        try {
          process.kill(childPid, 'SIGKILL');
        } catch {
          // ignore
        }
      }
      expect(stillAlive).toBe(false);
    }, 10_000);

    it('bounds large (>200 KiB) command output to head+tail with fullOutputPath well under 1 MiB without killing the command (G9)', async () => {
      const cwd = await mkdtemp(join(tmpdir(), 'lilka-shell-g9-truncate-'));
      tempDirs.push(cwd);
      let spillPath: string | undefined;
      try {
        const script =
          process.platform === 'win32'
            ? "node -e \"console.log('HEAD_MARKER'); for(let i=0;i<6000;i++) console.log('line-'+i+'-'+'x'.repeat(40)); console.log('TAIL_MARKER');\""
            : 'printf "HEAD_MARKER\\n"; i=0; while [ $i -lt 5500 ]; do printf "line-%05d-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\\n" "$i"; i=$((i+1)); done; printf "TAIL_MARKER\\n"';
        const result = await shellMod.run(script, cwd, 15_000);
        spillPath = result.fullOutputPath;

        expect(result.exitCode).toBe(0);
        expect(result.timedOut).toBe(false);
        expect(result.truncated).toBe(true);
        expect(result.fullOutputPath).toBeTruthy();
        expect(result.output).toContain('HEAD_MARKER');
        expect(result.output).toContain('TAIL_MARKER');
        expect(result.output).toContain('output truncated');
        expect(result.output).toContain(result.fullOutputPath!);

        const serializedBytes = Buffer.byteLength(JSON.stringify(result), 'utf8');
        expect(serializedBytes).toBeLessThan(24 * 1024);
        expect('stdout' in result).toBe(false);
        expect('stderr' in result).toBe(false);

        const fullLog = await readFile(result.fullOutputPath!, 'utf8');
        expect(Buffer.byteLength(fullLog, 'utf8')).toBeGreaterThan(250 * 1024);
        expect(fullLog).toContain('HEAD_MARKER');
        expect(fullLog).toContain('line-02500-');
        expect(fullLog).toContain('TAIL_MARKER');
      } finally {
        if (spillPath) await rm(spillPath, { force: true });
      }
    }, 15_000);

    it('uses non-login -c shell invocation on POSIX to avoid login profile overhead', () => {
      expect(SHELL_SHARED).toContain("['-c', command]");
      expect(SHELL_SHARED).not.toContain("['-lc', command]");
    });

    it('resolves promptly after shell exit even when a background child inherits stdout (G8 exit grace)', async () => {
      if (process.platform === 'win32') return;
      const cwd = await mkdtemp(join(tmpdir(), 'lilka-shell-g8-exit-grace-'));
      tempDirs.push(cwd);
      const pidFile = join(cwd, 'bg.pid');
      let bgPid: number | undefined;
      try {
        const startedAt = Date.now();
        const result = await shellMod.run(`sleep 30 & echo $! > "${pidFile}"; echo done`, cwd, 10_000);
        const elapsedMs = Date.now() - startedAt;
        bgPid = Number((await readFile(pidFile, 'utf8')).trim());

        expect(result.exitCode).toBe(0);
        expect(result.timedOut).toBe(false);
        expect(result.output).toContain('done');
        expect(elapsedMs).toBeLessThan(3_000);
      } finally {
        if (bgPid && Number.isInteger(bgPid) && bgPid > 0) {
          try {
            process.kill(bgPid, 'SIGKILL');
          } catch {
            // already exited
          }
        }
      }
    }, 10_000);
  });

  describe('FILESYSTEM_SHARED LILKA_AGENTS_HOME & LILKA_CLI_UNRESTRICTED_FS', () => {
    it('resolves LILKA_AGENTS_HOME when set and falls back to ~/.agents when unset', () => {
      delete process.env.LILKA_AGENTS_HOME;
      expect(fsMod.resolveAgentsHome()).toBe(resolve(join(homedir(), '.agents')));

      process.env.LILKA_AGENTS_HOME = '/tmp/custom-lilka-agents-home';
      expect(fsMod.resolveAgentsHome()).toBe(resolve('/tmp/custom-lilka-agents-home'));
    });

    it('allows reading non-secret files under LILKA_AGENTS_HOME and enforces workspace boundary by default', async () => {
      delete process.env.LILKA_CLI_UNRESTRICTED_FS;
      const workspace = await mkdtemp(join(tmpdir(), 'lilka-fs-ws-'));
      const agentsHome = await mkdtemp(join(tmpdir(), 'lilka-fs-agents-home-'));
      const outside = await mkdtemp(join(tmpdir(), 'lilka-fs-outside-'));
      tempDirs.push(workspace, agentsHome, outside);

      process.env.LILKA_AGENTS_HOME = agentsHome;
      const agentNote = join(agentsHome, 'README.md');
      const outsideFile = join(outside, 'config.txt');
      await writeFile(agentNote, 'hello agents', 'utf8');
      await writeFile(outsideFile, 'hello outside', 'utf8');

      expect(await fsMod.readablePath(agentNote, { projectRoot: workspace })).toBe(await realpath(agentNote));
      await expect(fsMod.readablePath(outsideFile, { projectRoot: workspace })).rejects.toThrow(/outside the workspace boundary/);
      await expect(fsMod.writablePath(join(outside, 'new.txt'), { projectRoot: workspace })).rejects.toThrow(/outside the workspace boundary/);
    });

    it('allows reading and writing outside workspace when LILKA_CLI_UNRESTRICTED_FS=true while still blocking secret files', async () => {
      process.env.LILKA_CLI_UNRESTRICTED_FS = 'true';
      const workspace = await mkdtemp(join(tmpdir(), 'lilka-fs-unrestricted-ws-'));
      const agentsHome = await mkdtemp(join(tmpdir(), 'lilka-fs-custom-agents-'));
      const outside = await mkdtemp(join(tmpdir(), 'lilka-fs-unrestricted-outside-'));
      tempDirs.push(workspace, agentsHome, outside);

      process.env.LILKA_AGENTS_HOME = agentsHome;

      const outsideExisting = join(outside, 'etc-like.conf');
      await writeFile(outsideExisting, 'server=on\n', 'utf8');

      // Outside read and write (both existing & new file) succeed under LILKA_CLI_UNRESTRICTED_FS=true
      expect(await fsMod.readablePath(outsideExisting, { projectRoot: workspace })).toBe(await realpath(outsideExisting));
      expect(await fsMod.writablePath(join(outside, 'sub', 'new.conf'), { projectRoot: workspace })).toBe(join(await realpath(outside), 'sub', 'new.conf'));

      // Secret files MUST still be blocked even when unrestricted FS is enabled
      const workspaceAgentsDir = join(workspace, '.agents');
      await mkdir(workspaceAgentsDir, { recursive: true });
      const projectAgentsEnv = join(workspaceAgentsDir, '.env');
      const customAgentsEnv = join(agentsHome, '.env');
      const customAgentsEnvLocal = join(agentsHome, '.env.local');
      const secretCacheKey = join(outside, '.local-secret-cache-key');
      const oauthKey = join(outside, '.oauth-key');
      await Promise.all([
        writeFile(projectAgentsEnv, 'SECRET=1\n', 'utf8'),
        writeFile(customAgentsEnv, 'SECRET=2\n', 'utf8'),
        writeFile(customAgentsEnvLocal, 'SECRET=3\n', 'utf8'),
        writeFile(secretCacheKey, 'key', 'utf8'),
        writeFile(oauthKey, 'key', 'utf8'),
      ]);

      for (const secretPath of [projectAgentsEnv, customAgentsEnv, customAgentsEnvLocal, secretCacheKey, oauthKey]) {
        await expect(fsMod.readablePath(secretPath, { projectRoot: workspace })).rejects.toThrow(/secret file/i);
        await expect(fsMod.writablePath(secretPath, { projectRoot: workspace })).rejects.toThrow(/secret file/i);
      }

      // Non-secret template .env.example remains readable
      const envExample = join(agentsHome, '.env.example');
      await writeFile(envExample, 'KEY=example\n', 'utf8');
      expect(await fsMod.readablePath(envExample, { projectRoot: workspace })).toBe(await realpath(envExample));
    });

    it('maps ENOENT in readablePath to a clean ENOENT error message', async () => {
      const workspace = await mkdtemp(join(tmpdir(), 'lilka-fs-enoent-'));
      tempDirs.push(workspace);
      let caught: (Error & { code?: string }) | undefined;
      try {
        await fsMod.readablePath('does-not-exist.ts', { projectRoot: workspace });
      } catch (error) {
        caught = error as Error & { code?: string };
      }
      expect(caught).toBeDefined();
      expect(caught?.code).toBe('ENOENT');
      expect(caught?.message).toBe('File or directory not found: "does-not-exist.ts"');
    });
  });

  describe('P0-8 & P1-2 — deduplicated output capture and safer filesystem tools', () => {
    it('captures unified output without duplicating stdout and includes stderr only when distinct', async () => {
      const cwd = await mkdtemp(join(tmpdir(), 'lilka-stdio-capture-'));
      tempDirs.push(cwd);

      const shellRes = await shellMod.run('printf "out-msg"; printf "err-msg" >&2', cwd);
      expect(shellRes.exitCode).toBe(0);
      expect('stdout' in shellRes).toBe(false);
      expect(shellRes.stderr).toBe('err-msg');
      expect(shellRes.output).toContain('out-msg');
      expect(shellRes.output).toContain('err-msg');

      const stdoutOnlyRes = await shellMod.run('printf "only-stdout"', cwd);
      expect(stdoutOnlyRes.output).toBe('only-stdout');
      expect('stdout' in stdoutOnlyRes).toBe(false);
      expect('stderr' in stdoutOnlyRes).toBe(false);

      const runShellSpec = SHELL_TOOL_SPECS.find((spec) => spec.slug === 'run_shell');
      expect(runShellSpec?.description).toContain('stderr');
      expect(runShellSpec?.description).toContain('output');
      expect(runShellSpec?.description).toContain('exitCode');

      const gitRes = await gitMod.runGit(cwd, ['status']);
      expect(gitRes.output.length).toBeGreaterThan(0);
      expect('stdout' in gitRes).toBe(false);
      // stderr-only git error is already represented in output without duplication
      expect('stderr' in gitRes).toBe(false);
    });

    it('auto-creates parent dirs in file_write and errors on 0 matches in file_replace_text', async () => {
      const workspace = await mkdtemp(join(tmpdir(), 'lilka-fs-tools-exec-'));
      const toolDir = await mkdtemp(join(tmpdir(), 'lilka-fs-tools-mod-'));
      tempDirs.push(workspace, toolDir);
      const loaded = await loadSeedFsTools(toolDir, ['file_write', 'file_replace_text']);

      await loaded.get('file_write')!.execute({ path: 'nested/deep/file.txt', content: 'hello world' }, { projectRoot: workspace });
      expect(await readFile(join(workspace, 'nested/deep/file.txt'), 'utf8')).toBe('hello world');

      const fileReplace = loaded.get('file_replace_text')!;
      await expect(fileReplace.execute({ path: 'nested/deep/file.txt', search: 'absent', replace: 'x' }, { projectRoot: workspace })).rejects.toThrow(
        'Text to replace not found in nested/deep/file.txt',
      );
      const replaced = await fileReplace.execute({ path: 'nested/deep/file.txt', search: 'world', replace: 'lilka' }, { projectRoot: workspace });
      expect(replaced).toContain('1 occurrence');
      expect(await readFile(join(workspace, 'nested/deep/file.txt'), 'utf8')).toBe('hello lilka');
    });

    it('defaults omitted path to "." on dir_list, file_list, file_search, and file_find', async () => {
      const workspace = await mkdtemp(join(tmpdir(), 'lilka-fs-tools-defaults-'));
      const toolDir = await mkdtemp(join(tmpdir(), 'lilka-fs-tools-defaults-mod-'));
      tempDirs.push(workspace, toolDir);
      await mkdir(join(workspace, 'nested'), { recursive: true });
      await writeFile(join(workspace, 'nested/file.txt'), 'hello lilka', 'utf8');

      const loaded = await loadSeedFsTools(toolDir, ['dir_list', 'file_list', 'file_search', 'file_find']);
      const cases: Array<[string, Record<string, unknown>, string]> = [
        ['dir_list', {}, 'nested'],
        ['file_list', {}, 'nested'],
        ['file_search', { query: 'lilka' }, 'file.txt'],
        ['file_find', { pattern: 'file.txt' }, 'file.txt'],
      ];
      for (const [slug, args, expected] of cases) {
        const tool = loaded.get(slug)!;
        expect((tool.spec.parameters.required as string[]) ?? []).not.toContain('path');
        expect(await tool.execute(args, { projectRoot: workspace })).toContain(expected);
      }
    });

    it('sorts file_list/dir_list deterministically without fake ls -la metadata', async () => {
      const workspace = await mkdtemp(join(tmpdir(), 'lilka-fs-list-sort-'));
      const toolDir = await mkdtemp(join(tmpdir(), 'lilka-fs-list-mod-'));
      tempDirs.push(workspace, toolDir);
      await mkdir(join(workspace, 'z-dir'), { recursive: true });
      await mkdir(join(workspace, 'a-dir'), { recursive: true });
      await writeFile(join(workspace, 'b.txt'), 'beta', 'utf8');
      await writeFile(join(workspace, 'a.txt'), 'alpha', 'utf8');

      const loaded = await loadSeedFsTools(toolDir, ['file_list', 'dir_list']);
      for (const slug of ['file_list', 'dir_list'] as const) {
        const tool = loaded.get(slug)!;
        expect(tool.spec.seedVersion).toBeGreaterThanOrEqual(2);
        expect(tool.spec.description).toContain('newline-separated string');
        const out = await tool.execute({ path: '.' }, { projectRoot: workspace });
        expect(out).not.toContain('1 user group');
        const lines = out.split('\n');
        expect(lines).toHaveLength(4);
        expect(lines[0]).toBe('[dir] a-dir/');
        expect(lines[1]).toBe('[dir] z-dir/');
        expect(lines[2]).toMatch(/^\[file\] a\.txt \(5 bytes, \d{4}-\d{2}-\d{2}\)$/);
        expect(lines[3]).toMatch(/^\[file\] b\.txt \(4 bytes, \d{4}-\d{2}-\d{2}\)$/);
      }
    });

    it('accepts startLine/endLine aliases in file_read_range and replaceAll option in file_replace_text', async () => {
      const workspace = await mkdtemp(join(tmpdir(), 'lilka-fs-aliases-'));
      const toolDir = await mkdtemp(join(tmpdir(), 'lilka-fs-aliases-mod-'));
      tempDirs.push(workspace, toolDir);
      await writeFile(join(workspace, 'sample.txt'), 'one\ntwo\nthree\ntwo\n', 'utf8');

      const loaded = await loadSeedFsTools(toolDir, ['file_read_range', 'file_replace_text']);
      const readRange = loaded.get('file_read_range')!;
      expect(readRange.spec.seedVersion).toBeGreaterThanOrEqual(2);
      expect((readRange.spec.parameters.properties as Record<string, unknown>).startLine).toBeDefined();
      expect((readRange.spec.parameters.properties as Record<string, unknown>).endLine).toBeDefined();
      expect(await readRange.execute({ path: 'sample.txt', start: 2, end: 3 }, { projectRoot: workspace })).toContain('2| two\n3| three');
      expect(await readRange.execute({ path: 'sample.txt', startLine: 2, endLine: 3 }, { projectRoot: workspace })).toContain('2| two\n3| three');
      await expect(readRange.execute({ path: 'sample.txt', startLine: 3, endLine: 2 }, { projectRoot: workspace })).rejects.toThrow(/Invalid line range/);

      const replaceText = loaded.get('file_replace_text')!;
      expect(replaceText.spec.seedVersion).toBeGreaterThanOrEqual(2);
      expect((replaceText.spec.parameters.properties as Record<string, unknown>).replaceAll).toBeDefined();
      // Default (replaceAll omitted) is false -> rejects ambiguous matches
      await expect(replaceText.execute({ path: 'sample.txt', search: 'two', replace: 'TWO' }, { projectRoot: workspace })).rejects.toThrow(
        /2 occurrences.*replaceAll=false/,
      );
      await expect(replaceText.execute({ path: 'sample.txt', search: 'two', replace: 'TWO', replaceAll: false }, { projectRoot: workspace })).rejects.toThrow(
        /2 occurrences.*replaceAll=false/,
      );
      // File remains unchanged on replaceAll=false conflict
      expect(await readFile(join(workspace, 'sample.txt'), 'utf8')).toBe('one\ntwo\nthree\ntwo\n');

      // Unique match succeeds with replaceAll: false
      await replaceText.execute({ path: 'sample.txt', search: 'three', replace: 'THREE', replaceAll: false }, { projectRoot: workspace });
      expect(await readFile(join(workspace, 'sample.txt'), 'utf8')).toBe('one\ntwo\nTHREE\ntwo\n');

      // Explicit replaceAll: true replaces all occurrences
      const allRes = await replaceText.execute({ path: 'sample.txt', search: 'two', replace: 'TWO', replaceAll: true }, { projectRoot: workspace });
      expect(allRes).toContain('2 occurrence');
      expect(await readFile(join(workspace, 'sample.txt'), 'utf8')).toBe('one\nTWO\nTHREE\nTWO\n');
    });

    it('documents deduplicated return shapes, readOnly metadata, and bounds >250 KiB git_diff under 24 KiB JSON with fullOutputPath spill', async () => {
      const expectedReadOnlyGit = new Set(['git_status', 'git_log', 'git_diff', 'git_branch_list', 'git_remote_list', 'git_stash_list', 'git_tag_list']);
      for (const spec of GIT_TOOL_SPECS) {
        expect(spec.seedVersion).toBe(4);
        expect(spec.description).toContain('{ output, exitCode, signal, timedOut, stderr?, truncated?, fullOutputPath? }');
        expect(Boolean(spec.readOnly)).toBe(expectedReadOnlyGit.has(spec.slug));
      }

      const runShell = SHELL_TOOL_SPECS.find((spec) => spec.slug === 'run_shell')!;
      expect(runShell.pack).toBe('shell');
      expect(runShell.tags).toEqual(['shell', 'system']);
      expect(runShell.timeoutMs).toBe(1_800_000);
      expect(runShell.seedVersion).toBe(5);
      expect(runShell.readOnly).toBeUndefined();
      expect(runShell.description).toContain('{ output, exitCode, signal, timedOut, stderr?, truncated?, fullOutputPath? }');
      expect(SHELL_SHARED).toContain('DEFAULT_TIMEOUT_MS = 300_000');
      expect(SHELL_SHARED).toContain('MAX_TIMEOUT_MS = 1_800_000');

      const rtkFilter = SHELL_TOOL_SPECS.find((spec) => spec.slug === 'rtk_filter_text')!;
      expect(rtkFilter.readOnly).toBe(true);
      expect(rtkFilter.seedVersion).toBe(5);

      const shellPrefixed = SHELL_TOOL_SPECS.filter((spec) => spec.slug.startsWith('shell_'));
      expect(shellPrefixed).toHaveLength(10);
      for (const spec of shellPrefixed) {
        expect(spec.seedVersion).toBe(5);
        expect(spec.readOnly).toBe(true);
        expect(spec.description).toContain('{ output, exitCode, signal, timedOut, stderr?, truncated?, fullOutputPath? }');
      }

      // Execute git_diff with paths & path filter against a real repo
      const repo = await mkdtemp(join(tmpdir(), 'lilka-git-diff-paths-'));
      const gitToolDir = await mkdtemp(join(tmpdir(), 'lilka-git-diff-mod-'));
      tempDirs.push(repo, gitToolDir);
      execFileSync('git', ['init', repo]);
      execFileSync('git', ['-C', repo, 'config', 'user.email', 'qa@example.com']);
      execFileSync('git', ['-C', repo, 'config', 'user.name', 'QA']);
      execFileSync('git', ['-C', repo, 'config', 'commit.gpgsign', 'false']);
      await writeFile(join(repo, 'a.txt'), 'a1\n', 'utf8');
      await writeFile(join(repo, 'b.txt'), 'b1\n', 'utf8');
      execFileSync('git', ['-C', repo, 'add', '.']);
      execFileSync('git', ['-C', repo, 'commit', '-m', 'init']);
      await writeFile(join(repo, 'a.txt'), 'a1\na2\n', 'utf8');
      await writeFile(join(repo, 'b.txt'), 'b1\nb2\n', 'utf8');

      const gitDiffSpec = GIT_TOOL_SPECS.find((spec) => spec.slug === 'git_diff')!;
      await writeFile(join(gitToolDir, '_git.ts'), GIT_SHARED, 'utf8');
      await writeFile(join(gitToolDir, 'git_diff.ts'), gitDiffSpec.source, 'utf8');
      const gitDiffMod = (await import(pathToFileURL(join(gitToolDir, 'git_diff.ts')).href)) as {
        default: (
          input: Record<string, unknown>,
          context: { projectRoot: string },
        ) => Promise<{ output: string; exitCode: number | null; truncated?: boolean; fullOutputPath?: string }>;
      };

      const onlyA = await gitDiffMod.default({ paths: ['a.txt'] }, { projectRoot: repo });
      expect(onlyA.exitCode).toBe(0);
      expect(onlyA.output).toContain('+a2');
      expect(onlyA.output).not.toContain('+b2');

      const onlyBAlias = await gitDiffMod.default({ path: 'b.txt' }, { projectRoot: repo });
      expect(onlyBAlias.exitCode).toBe(0);
      expect(onlyBAlias.output).toContain('+b2');
      expect(onlyBAlias.output).not.toContain('+a2');

      await expect(gitDiffMod.default({ paths: ['../escape'] }, { projectRoot: repo })).rejects.toThrow(/Path traversal/);

      // Large (>250 KiB) git_diff stays under 24 KiB JSON with fullOutputPath spill and no stdout duplication
      const largeLines = ['DIFF_HEAD_MARKER'];
      for (let i = 0; i < 6500; i += 1) {
        largeLines.push(`diff-line-${String(i).padStart(5, '0')}-${'z'.repeat(40)}`);
      }
      largeLines.push('DIFF_TAIL_MARKER');
      await writeFile(join(repo, 'a.txt'), `${largeLines.join('\n')}\n`, 'utf8');

      let gitSpillPath: string | undefined;
      try {
        const bigDiff = await gitDiffMod.default({ paths: ['a.txt'] }, { projectRoot: repo });
        gitSpillPath = bigDiff.fullOutputPath;
        expect(bigDiff.exitCode).toBe(0);
        expect(bigDiff.truncated).toBe(true);
        expect(bigDiff.fullOutputPath).toBeTruthy();
        expect(bigDiff.output).toContain('DIFF_HEAD_MARKER');
        expect(bigDiff.output).toContain('DIFF_TAIL_MARKER');
        expect('stdout' in bigDiff).toBe(false);
        expect(Buffer.byteLength(JSON.stringify(bigDiff), 'utf8')).toBeLessThan(24 * 1024);

        const fullDiffLog = await readFile(bigDiff.fullOutputPath!, 'utf8');
        expect(Buffer.byteLength(fullDiffLog, 'utf8')).toBeGreaterThan(250 * 1024);
        expect(fullDiffLog).toContain('DIFF_HEAD_MARKER');
        expect(fullDiffLog).toContain('diff-line-03000-');
        expect(fullDiffLog).toContain('DIFF_TAIL_MARKER');
      } finally {
        if (gitSpillPath) await rm(gitSpillPath, { force: true });
      }
    });
  });
});

async function loadSeedFsTools(toolDir: string, slugs: readonly string[]) {
  await writeFile(join(toolDir, '_workspace.ts'), FILESYSTEM_SHARED, 'utf8');
  const loaded = new Map<
    string,
    { spec: (typeof FILESYSTEM_TOOL_SPECS)[number]; execute: (input: Record<string, unknown>, context: { projectRoot: string }) => Promise<string> }
  >();
  for (const slug of slugs) {
    const spec = FILESYSTEM_TOOL_SPECS.find((item) => item.slug === slug);
    if (!spec) throw new Error(`Missing spec: ${slug}`);
    await writeFile(join(toolDir, `${slug}.ts`), spec.source, 'utf8');
  }
  for (const slug of slugs) {
    const spec = FILESYSTEM_TOOL_SPECS.find((item) => item.slug === slug)!;
    const mod = (await import(pathToFileURL(join(toolDir, `${slug}.ts`)).href)) as {
      default: (input: Record<string, unknown>, context: { projectRoot: string }) => Promise<string>;
    };
    loaded.set(slug, { spec, execute: mod.default });
  }
  return loaded;
}
