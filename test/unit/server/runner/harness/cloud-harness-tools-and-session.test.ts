import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CloudManifest } from '@/server/apps/coding-agents/cloud/domain/cloud-manifest';
import type { EgressPolicyService } from '@/server/apps/coding-agents/cloud/domain/services/egress-policy.service';
import {
  CLOUD_HARNESS_BUILTIN_HTTP_TOOL,
  CLOUD_HARNESS_BUILTIN_SHELL_TOOL,
  CloudHarnessToolRegistry,
} from '@/server/apps/coding-agents/runner/harness/application/cloud-harness-tool-registry';
import { TypeOrmCloudHarnessSessionRepository } from '@/server/apps/coding-agents/runner/harness/outbound/typeorm-cloud-harness-session.repository';
import { packHarnessDirectory, unpackHarnessBundle } from '@/server/shared/cloud/cloud-lilka-bundle';

const cleanup: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  for (const directory of cleanup.splice(0)) await rm(directory, { recursive: true, force: true });
});

async function fixtureRoot() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-cloud-tool-registry-'));
  cleanup.push(root);
  await mkdir(join(root, 'resources', 'tools', 'echo'), { recursive: true });
  await writeFile(
    join(root, 'manifest.yaml'),
    `schemaVersion: 2
project:
  id: qa
  name: QA
resources:
  tool:
    - id: echo
      path: resources/tools/echo/tool.yaml
`,
  );
  await writeFile(
    join(root, 'resources/tools/echo/tool.yaml'),
    `delivery: embedded
artifact:
  schemaVersion: 1
  type: tool
  ref: tool:echo
  name: Echo
  runtimeName: echo_custom
  description: Echo JSON input
  version: 1.0.0
  inputSchema:
    type: object
    properties:
      message:
        type: string
  executor:
    type: script
    runtime: typescript
    entrypoint: index.ts
    files:
      index.ts: |
        const input = JSON.parse(await Bun.stdin.text());
        console.log(JSON.stringify({ message: input.message }));
  permissions:
    network:
      hosts: []
      protocols: [https]
      methods: [GET]
      allowRedirects: false
      allowPrivate: false
    filesystem: read
    subprocess: true
    secrets: []
    limits:
      timeoutMs: 5000
      memoryMiB: 64
      maxInputBytes: 1024
      maxOutputBytes: 4096
      maxConcurrency: 1
  compatibility:
    platforms: [linux]
    minLilkaVersion: null
    enforcement: {}
`,
  );
  return root;
}

function manifest(tools: string[]): CloudManifest {
  return {
    schemaVersion: 2,
    runtime: { name: 'lilka', version: '1.0.0', entrypoint: 'runtime/main.ts' },
    target: { kind: 'agent', id: 'agent:triage' },
    tools,
    secrets: [],
    network: { allowHosts: ['example.com'] },
    filesystem: { writable: true, maxBytes: 1024 },
    limits: { durationMs: 30_000, memoryMiB: 256, cpuMillis: 500 },
  };
}

describe('CloudHarnessToolRegistry', () => {
  it('loads custom script tools from a packed harness bundle archive', async () => {
    const root = await fixtureRoot();
    const archive = await packHarnessDirectory(root);
    const files = await unpackHarnessBundle(archive);
    expect(files.has('resources/tools/echo/tool.yaml')).toBe(true);

    const workspace = await mkdtemp(join(tmpdir(), 'lilka-cloud-tool-workspace-'));
    cleanup.push(workspace);
    const workspaceRoot = join(workspace, 'root');
    await mkdir(workspaceRoot, { recursive: true });
    for (const [filePath, body] of files) {
      const target = join(workspaceRoot, filePath);
      await mkdir(join(target, '..'), { recursive: true });
      await writeFile(target, body);
    }

    const egress = { assertAllowed: async (rawUrl: string) => new URL(rawUrl) } as EgressPolicyService;
    const registry = new CloudHarnessToolRegistry(egress);
    const tools = await registry.load({
      workspaceRoot,
      manifest: manifest(['tool:echo', 'echo_custom']),
      secrets: {},
    });

    expect(tools.has('tool:echo')).toBe(true);
    expect(tools.has('echo_custom')).toBe(true);
    const result = await tools.get('echo_custom')!.call('echo_custom', { message: 'hello harness' });
    expect(result).toEqual({ message: 'hello harness' });
  });

  it('executes built-in shell and http tools with egress policy', async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('ok-from-cloud');
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');

    const root = await fixtureRoot();
    const workspace = join(root, 'workspace');
    await mkdir(join(workspace, 'root'), { recursive: true });
    await writeFile(join(workspace, 'root', 'manifest.yaml'), 'schemaVersion: 2\nproject: { id: qa, name: QA }\nresources: {}\n');

    const egress = { assertAllowed: async (rawUrl: string) => new URL(rawUrl) } as EgressPolicyService;
    const registry = new CloudHarnessToolRegistry(egress);
    const tools = await registry.load({
      workspaceRoot: join(workspace, 'root'),
      manifest: {
        ...manifest([CLOUD_HARNESS_BUILTIN_SHELL_TOOL, CLOUD_HARNESS_BUILTIN_HTTP_TOOL]),
        network: { allowHosts: ['127.0.0.1'] },
      },
      secrets: {},
    });

    const shell = await tools.get(CLOUD_HARNESS_BUILTIN_SHELL_TOOL)!.call(CLOUD_HARNESS_BUILTIN_SHELL_TOOL, { command: 'printf cloud-shell' });
    expect(shell).toMatchObject({ output: 'cloud-shell', exitCode: 0, timedOut: false });

    const http = await tools.get(CLOUD_HARNESS_BUILTIN_HTTP_TOOL)!.call(CLOUD_HARNESS_BUILTIN_HTTP_TOOL, {
      url: `http://127.0.0.1:${address.port}/health`,
      method: 'GET',
    });
    expect(http).toEqual({ status: 200, body: 'ok-from-cloud' });
  });
});

describe('TypeOrmCloudHarnessSessionRepository', () => {
  it('bootstraps a running harness session keyed by runId', async () => {
    const saved: Array<Record<string, unknown>> = [];
    const repository = {
      findOneBy: async ({ runId }: { runId: string }) => saved.find((row) => row.runId === runId) ?? null,
      create: (value: Record<string, unknown>) => value,
      save: async (value: Record<string, unknown>) => {
        const next = { id: 'session-1', ...value };
        const index = saved.findIndex((row) => row.runId === value.runId);
        if (index >= 0) saved[index] = next;
        else saved.push(next);
        return next;
      },
    };
    const sessions = new TypeOrmCloudHarnessSessionRepository(repository as never);
    const first = await sessions.bootstrap({
      runId: 'run-1',
      taskId: 'task-1',
      projectId: 'project-1',
      bundleDigest: 'sha256:abc',
      workspaceRef: '/tmp/lilka-cloud-harness-1',
    });
    expect(first).toMatchObject({
      id: 'session-1',
      runId: 'run-1',
      taskId: 'task-1',
      projectId: 'project-1',
      bundleDigest: 'sha256:abc',
      workspaceRef: '/tmp/lilka-cloud-harness-1',
      status: 'running',
    });

    const resumed = await sessions.bootstrap({
      runId: 'run-1',
      taskId: 'task-1',
      projectId: 'project-1',
      bundleDigest: 'sha256:def',
      workspaceRef: '/tmp/lilka-cloud-harness-2',
    });
    expect(resumed).toMatchObject({
      id: 'session-1',
      bundleDigest: 'sha256:def',
      workspaceRef: '/tmp/lilka-cloud-harness-2',
      status: 'running',
    });
    expect(saved).toHaveLength(1);
  });
});
