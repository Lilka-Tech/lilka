import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MANAGE_COMMANDS, registerTier2ManageCommands, runManageCommand } from '@/cli/commands/manage';
import { runServeCommand, type ServeReadyInfo } from '@/cli/commands/serve';
import {
  applyCliRuntimeEnvIsolation,
  CLI_SERVER_ENDPOINT_FILENAME,
  createDaemonTrpcClient,
  discoverRunningDaemon,
} from '@/cli/services/cli-daemon-client.service';
import type { CliCommandHandler, CliGlobalOptions, CliIo, CliRuntimeHandle } from '@/cli/types';

const tempDirs: string[] = [];

function createGlobalOptions(overrides: Partial<CliGlobalOptions> = {}): CliGlobalOptions {
  return {
    ephemeral: false,
    noHooks: true,
    unrestrictedFs: false,
    quiet: false,
    output: 'json',
    help: false,
    version: false,
    ...overrides,
  };
}

function createCaptureIo(envOverrides?: NodeJS.ProcessEnv): {
  io: CliIo;
  stdout: () => string;
  stderr: () => string;
  reset: () => void;
} {
  let out = '';
  let err = '';
  return {
    io: {
      stdoutWrite(chunk: string) {
        out += chunk;
      },
      stderrWrite(chunk: string) {
        err += chunk;
      },
      env: envOverrides ?? process.env,
    },
    stdout: () => out,
    stderr: () => err,
    reset() {
      out = '';
      err = '';
    },
  };
}

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('Tier 2 CLI management commands & daemon serve', () => {
  it('runs doctor --output json --ephemeral and verifies bun, sqlite3, sqlite-vec, and harness-fs pass', async () => {
    const capture = createCaptureIo({
      ...process.env,
      OPENAI_API_KEY: 'sk-doctor-probe-placeholder',
    });

    const exitCode = await runManageCommand(
      'doctor',
      ['--output', 'json', '--ephemeral'],
      createGlobalOptions({ output: 'text', ephemeral: false }),
      capture.io,
    );

    expect(exitCode).toBe(0);
    expect(capture.stderr()).toBe('');

    const report = JSON.parse(capture.stdout().trim()) as {
      schemaVersion: number;
      healthy: boolean;
      checks: Array<{ name: string; status: 'pass' | 'warn' | 'fail'; fatal: boolean; detail: string; meta?: Record<string, unknown> }>;
      summary: { pass: number; warn: number; fail: number };
    };

    expect(report.schemaVersion).toBe(1);
    expect(report.healthy).toBe(true);
    expect(report.summary.fail).toBe(0);

    const byName = new Map(report.checks.map((check) => [check.name, check]));
    expect(byName.get('bun')?.status).toBe('pass');
    expect(byName.get('sqlite3')?.status).toBe('pass');
    expect(byName.get('sqlite-vec')?.status).toBe('pass');
    expect(byName.get('harness-fs')?.status).toBe('pass');
    expect(byName.get('dataDir')?.status).toBe('pass');
    expect(byName.get('providers')?.status).toBe('pass');
    expect(byName.get('providers')?.detail).toContain('OPENAI_API_KEY');
    expect(capture.stdout()).not.toContain('sk-doctor-probe-placeholder');

    const textCapture = createCaptureIo(process.env);
    const textExit = await runManageCommand('doctor', ['--ephemeral'], createGlobalOptions({ output: 'text' }), textCapture.io);
    expect(textExit).toBe(0);
    expect(textCapture.stdout()).toContain('CHECK');
    expect(textCapture.stdout()).toContain('sqlite-vec');
    expect(textCapture.stdout()).toContain('harness-fs');
  });

  it('registers all Tier 2 management commands via registerTier2ManageCommands', () => {
    const registered = new Map<string, CliCommandHandler>();
    registerTier2ManageCommands((name, handler) => {
      registered.set(name, handler);
    });
    expect([...registered.keys()].sort()).toEqual([...MANAGE_COMMANDS].sort());
  });

  it('exercises projects, agents, providers, models, lines, skills, mcps, and acps against an isolated ephemeral DB', async () => {
    const workspaceDir = await createTempDir('lilka-manage-ws-');
    const canonicalWorkspace = await realpath(workspaceDir);

    const global = createGlobalOptions({ ephemeral: true, output: 'json' });
    const envHandle = await applyCliRuntimeEnvIsolation(global);
    let runtime: CliRuntimeHandle | null = null;

    try {
      const { bootstrapCliRuntime } = await import('@/cli/bootstrap.js');
      runtime = await bootstrapCliRuntime({ ephemeralDir: envHandle.ephemeralDir });

      const execJson = async (command: (typeof MANAGE_COMMANDS)[number], subArgs: string[]) => {
        const capture = createCaptureIo();
        const code = await runManageCommand(command, subArgs, global, capture.io, { runtime: runtime! });
        return { code, data: JSON.parse(capture.stdout().trim()) as Record<string, any>, raw: capture.stdout(), stderr: capture.stderr() };
      };

      // 1. projects init & projects list & projects info
      const initRes = await execJson('projects', ['init', workspaceDir]);
      expect(initRes.code).toBe(0);
      expect(initRes.data.created).toBe(true);
      expect(initRes.data.project.localFolderPath).toBe(canonicalWorkspace);
      const projectId = initRes.data.project.id as string;
      expect(typeof projectId).toBe('string');

      const projectsList = await execJson('projects', ['list']);
      expect(projectsList.code).toBe(0);
      expect(projectsList.data.projects.some((project: { id: string }) => project.id === projectId)).toBe(true);

      const projectInfo = await execJson('projects', ['info', projectId]);
      expect(projectInfo.code).toBe(0);
      expect(projectInfo.data.project.id).toBe(projectId);

      // 2. agents create, list, show, update, delete
      const createAgent = await execJson('agents', [
        'create',
        '--name',
        'CLI Test Agent',
        '--description',
        'Integration test agent',
        '--prompt',
        'Be concise and verify facts.',
        '--project',
        projectId,
      ]);
      expect(createAgent.code).toBe(0);
      expect(createAgent.data.created).toBe(true);
      const agentId = createAgent.data.agent.id as string;
      expect(createAgent.data.agent.name).toBe('CLI Test Agent');
      expect(createAgent.data.agent.scopeProjectId).toBe(projectId);

      const agentsList = await execJson('agents', ['list', '--project', projectId]);
      expect(agentsList.code).toBe(0);
      expect(agentsList.data.agents.some((agent: { id: string }) => agent.id === agentId)).toBe(true);

      const agentShow = await execJson('agents', ['show', agentId]);
      expect(agentShow.code).toBe(0);
      expect(agentShow.data.agent.id).toBe(agentId);
      expect(agentShow.data.agent.systemPrompt).toBe('Be concise and verify facts.');
      expect(agentShow.data.agent.readiness.source).toBe('configuration');

      const agentUpdate = await execJson('agents', ['update', agentId, '--description', 'Updated CLI description']);
      expect(agentUpdate.code).toBe(0);
      expect(agentUpdate.data.updated).toBe(true);
      expect(agentUpdate.data.agent.description).toBe('Updated CLI description');

      const agentDelete = await execJson('agents', ['delete', agentId]);
      expect(agentDelete.code).toBe(0);
      expect(agentDelete.data.deleted).toBe(true);
      expect(agentDelete.data.id).toBe(agentId);

      const agentsAfterDelete = await execJson('agents', ['list', '--project', projectId]);
      expect(agentsAfterDelete.data.agents.some((agent: { id: string }) => agent.id === agentId)).toBe(false);

      // 3. providers list, set-key, test
      const providersList = await execJson('providers', ['list']);
      expect(providersList.code).toBe(0);
      expect(Array.isArray(providersList.data.providers)).toBe(true);

      const setKey = await execJson('providers', [
        'set-key',
        'custom',
        '--api-key',
        'sk-secret-value-never-printed',
        '--base-url',
        'https://custom-llm.internal.test/v1',
      ]);
      expect(setKey.code).toBe(0);
      expect(setKey.data.updated).toBe(true);
      expect(setKey.data.provider.name).toBe('custom');
      expect(setKey.data.provider.hasApiKey).toBe(true);
      expect(setKey.data.provider.baseUrl).toBe('https://custom-llm.internal.test/v1');
      expect(setKey.raw).not.toContain('sk-secret-value-never-printed');

      const testProvider = await execJson('providers', ['test', 'custom']);
      expect(testProvider.code).toBe(0);
      expect(testProvider.data.ok).toBe(true);
      expect(testProvider.data.diagnostic.status).toBe('configured');

      // 4. models list, lines list, skills list, mcps list, acps list
      const modelsList = await execJson('models', ['list']);
      expect(modelsList.code).toBe(0);
      expect(Array.isArray(modelsList.data.models)).toBe(true);

      const linesList = await execJson('lines', ['list']);
      expect(linesList.code).toBe(0);
      expect(Array.isArray(linesList.data.lines)).toBe(true);

      const skillsList = await execJson('skills', ['list']);
      expect(skillsList.code).toBe(0);
      expect(Array.isArray(skillsList.data.skills)).toBe(true);
      if (skillsList.data.skills.length > 0) {
        const firstSkill = skillsList.data.skills[0] as { id: string; name: string };
        const skillRead = await execJson('skills', ['read', firstSkill.id]);
        expect(skillRead.code).toBe(0);
        expect(skillRead.data.skill.id).toBe(firstSkill.id);
      }

      const mcpsList = await execJson('mcps', ['list']);
      expect(mcpsList.code).toBe(0);
      expect(Array.isArray(mcpsList.data.mcps)).toBe(true);

      const acpsList = await execJson('acps', ['list']);
      expect(acpsList.code).toBe(0);
      expect(Array.isArray(acpsList.data.acps)).toBe(true);

      // 5. projects remove
      const removeProject = await execJson('projects', ['remove', projectId]);
      expect(removeProject.code).toBe(0);
      expect(removeProject.data.removed).toBe(true);
    } finally {
      if (runtime) {
        await runtime.close().catch(() => undefined);
      }
      envHandle.restoreEnv();
    }
  }, 60_000);

  it('cleans up stale dead-PID endpoint files in discoverRunningDaemon()', async () => {
    const dir = await createTempDir('lilka-stale-daemon-');
    const endpointFile = join(dir, CLI_SERVER_ENDPOINT_FILENAME);
    await writeFile(endpointFile, JSON.stringify({ host: '127.0.0.1', port: 59_123, pid: 99_999_999, startedAt: new Date().toISOString() }), { mode: 0o600 });

    const discovered = await discoverRunningDaemon(dir);
    expect(discovered).toBeNull();
    expect(existsSync(endpointFile)).toBe(false);
  });

  it('starts serve on 127.0.0.1:0, discovers daemon + queries tRPC, attaches manage command, and shuts down cleanly via AbortSignal', async () => {
    const tempDir = await createTempDir('lilka-serve-test-');
    const endpointFile = join(tempDir, '.cli-server.json');
    const abortController = new AbortController();
    const capture = createCaptureIo();

    let resolveReady!: (info: ServeReadyInfo) => void;
    const readyPromise = new Promise<ServeReadyInfo>((resolveWait) => {
      resolveReady = resolveWait;
    });

    const servePromise = runServeCommand(
      ['--port', '0', '--host', '127.0.0.1', '--endpoint-file', endpointFile, '--ephemeral', '--output', 'json'],
      createGlobalOptions({ output: 'json', ephemeral: true }),
      capture.io,
      {
        signal: abortController.signal,
        onReady(info) {
          resolveReady(info);
        },
      },
    );

    const ready = await Promise.race([
      readyPromise,
      servePromise.then((code) => {
        throw new Error(`serve exited prematurely with code ${code}: ${capture.stderr()}`);
      }),
    ]);

    try {
      expect(ready.event).toBe('lilka-cli-server-ready');
      expect(ready.host).toBe('127.0.0.1');
      expect(ready.port).toBeGreaterThan(0);
      expect(ready.pid).toBe(process.pid);
      expect(existsSync(endpointFile)).toBe(true);

      const fileStat = await stat(endpointFile);
      expect(fileStat.mode & 0o777).toBe(0o600);

      const readyJson = JSON.parse(capture.stdout().trim()) as ServeReadyInfo;
      expect(readyJson.port).toBe(ready.port);
      expect(readyJson.trpcUrl).toBe(`http://127.0.0.1:${ready.port}/trpc`);

      // Discover running daemon via endpoint file & verify /health
      const discovered = await discoverRunningDaemon(undefined, { endpointFile });
      expect(discovered).not.toBeNull();
      expect(discovered!.port).toBe(ready.port);
      expect(discovered!.pid).toBe(process.pid);
      expect(discovered!.url).toBe(`http://127.0.0.1:${ready.port}`);
      expect(discovered!.trpcUrl).toBe(`http://127.0.0.1:${ready.port}/trpc`);
      expect(discovered!.health?.product).toBe('lilka');
      expect(discovered!.health?.database).toBe('ready');

      // Query real tRPC procedures through createDaemonTrpcClient
      const trpcClient = createDaemonTrpcClient(discovered!.trpcUrl);
      const [providers, projects, agents] = await Promise.all([
        trpcClient.providerRouter.queryProviders.query(),
        trpcClient.projectRouter.queryProjects.query(),
        trpcClient.agentRouter.queryAgents.query(),
      ]);
      expect(Array.isArray(providers)).toBe(true);
      expect(Array.isArray(projects)).toBe(true);
      expect(Array.isArray(agents)).toBe(true);

      // Verify manage command transparently attaches to the running daemon (fast path, no local NestJS boot)
      const attachCapture = createCaptureIo();
      const attachStart = performance.now();
      const attachExit = await runManageCommand('providers', ['list'], createGlobalOptions({ output: 'json', ephemeral: false }), attachCapture.io, {
        endpointFile,
      });
      const attachDurationMs = performance.now() - attachStart;
      expect(attachExit).toBe(0);
      const attachedPayload = JSON.parse(attachCapture.stdout().trim()) as { providers: unknown[]; count: number };
      expect(attachedPayload.count).toBe(providers.length);
      expect(attachDurationMs).toBeLessThan(2_000);
    } finally {
      abortController.abort();
    }

    const exitCode = await servePromise;
    expect(exitCode).toBe(0);
    expect(existsSync(endpointFile)).toBe(false);

    const afterStop = await discoverRunningDaemon(undefined, { endpointFile });
    expect(afterStop).toBeNull();
  }, 60_000);
});
