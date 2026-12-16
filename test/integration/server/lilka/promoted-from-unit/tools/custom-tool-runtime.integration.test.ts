import { afterEach, describe, expect, it } from 'bun:test';
import { createServer, type Server } from 'node:http';
import { encryptToken } from '@/server/lilka/oauth-connections/domain/services/token-encryption.service';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';

const service = new CustomToolRuntimeService(
  {} as never,
  {} as never,
  {} as never,
  {} as never,
  {} as never,
  {} as never,
  {} as never,
  {} as never,
  { findOneBy: async () => ({}) } as never,
);

describe('CustomToolRuntimeService contracts', () => {
  const servers: Server[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  });
  it('only builds definitions for complete ready revisions in the active project', async () => {
    const ready = {
      id: 'tool-1',
      kind: 'custom',
      status: 'ready',
      projectId: 'project-a',
      ref: 'deploy',
      runtimeName: 'deploy_local',
      version: '1.0.0',
      digest: 'sha256:one',
      name: 'Deploy',
      description: 'Deploy',
      executor: { type: 'command', command: 'true' },
      parametersSchema: {},
    } as never;

    expect((await service.definition(ready, 'project-a'))?.name).toBe('deploy_local');
    for (const status of ['review-required', 'configuration-required', 'entitlement-required', 'incompatible', 'suspended', 'disabled', 'update-available']) {
      expect(await service.definition({ ...(ready as object), status } as never, 'project-a')).toBeNull();
    }
    expect(await service.definition(ready, 'project-b')).toBeNull();
  });

  it('revalidates the persisted revision immediately before execution', async () => {
    const attached = {
      id: 'tool-1',
      kind: 'custom',
      status: 'ready',
      projectId: 'project-a',
      ref: 'deploy',
      runtimeName: 'deploy_local',
      version: '1.0.0',
      digest: 'sha256:attached',
      name: 'Deploy',
      description: 'Deploy',
      executor: { type: 'command', command: 'true' },
      parametersSchema: {},
    } as never;
    const revisionTraces: any[] = [];
    const runtime = new CustomToolRuntimeService(
      {} as never,
      { findOne: async () => ({ ...(attached as object), digest: 'sha256:changed' }) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { create: (value: unknown) => value, save: async (value: unknown) => revisionTraces.push(value) } as never,
      { findOneBy: async () => ({}) } as never,
    );
    const definition = await runtime.definition(attached, 'project-a');

    await expect(definition?.execute?.({})).rejects.toThrow('revision changed after it was attached');
    expect(revisionTraces).toMatchObject([{ version: '1.0.0', digest: 'sha256:attached', status: 'failed', source: 'agent' }]);
  });

  it('injects configured tool secrets into HTTP header templates', async () => {
    const server = createServer((request, response) => {
      expect(request.headers.authorization).toBe('Bearer workshop-secret');
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ ok: true }));
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    const entity = {
      id: 'tool-http-secret',
      kind: 'custom',
      status: 'ready',
      projectId: 'project-a',
      ref: 'secure-lookup',
      runtimeName: 'secure_lookup',
      version: '1.0.0',
      digest: 'sha256:secret',
      name: 'Secure lookup',
      description: 'Secure lookup',
      executor: {
        type: 'http',
        method: 'GET',
        url: `http://127.0.0.1:${address.port}/secure`,
        query: {},
        headers: { Authorization: 'Bearer ${{secrets.api token}}' },
        responseType: 'json',
        allowRedirects: false,
        maxRedirects: 0,
      },
      parametersSchema: { type: 'object' },
      outputSchema: null,
      permissionManifest: {
        network: { hosts: ['127.0.0.1'], protocols: ['http'], methods: ['GET'], allowRedirects: false, allowPrivate: true },
        filesystem: 'none',
        subprocess: false,
        secrets: ['api token'],
        limits: { timeoutMs: 2000, memoryMiB: 64, maxInputBytes: 1024, maxOutputBytes: 4096, maxConcurrency: 1 },
      },
    } as never;
    const runtime = new CustomToolRuntimeService(
      { findOneBy: async () => ({ localFolderPath: process.cwd() }) } as never,
      { findOne: async () => entity } as never,
      {
        find: async () => [{ name: 'api token', encryptedValue: encryptToken('workshop-secret') }],
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        create: (value: Record<string, unknown>) => value,
        save: async (value: Record<string, unknown>) => value,
        findOne: async () => ({ id: 'trace-1', projectId: 'project-a', toolRef: 'secure-lookup' }),
      } as never,
      { findOneBy: async () => ({}) } as never,
    );

    const result = await runtime.executeByRefDetailed('project-a', 'secure-lookup', {});
    expect(result.output).toMatchObject({ status: 200, body: { ok: true } });
  });

  it('executes an approved local HTTP fixture and records a Workshop trace without payload contents', async () => {
    const server = createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ received: request.url }));
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    const traces: Array<Record<string, unknown>> = [];
    const entity = {
      id: 'tool-http',
      kind: 'custom',
      status: 'ready',
      projectId: 'project-a',
      ref: 'lookup',
      runtimeName: 'lookup_local',
      version: '1.0.0',
      digest: 'sha256:http',
      name: 'Lookup',
      description: 'Lookup',
      executor: {
        type: 'http',
        method: 'GET',
        url: `http://127.0.0.1:${address.port}/lookup`,
        query: { q: '${input.q}' },
        headers: {},
        responseType: 'json',
        allowRedirects: false,
        maxRedirects: 0,
      },
      parametersSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] },
      outputSchema: null,
      permissionManifest: {
        network: { hosts: ['127.0.0.1'], protocols: ['http'], methods: ['GET'], allowRedirects: false, allowPrivate: true },
        filesystem: 'none',
        subprocess: false,
        secrets: [],
        limits: { timeoutMs: 2000, memoryMiB: 64, maxInputBytes: 1024, maxOutputBytes: 4096, maxConcurrency: 1 },
      },
    } as never;
    const runtime = new CustomToolRuntimeService(
      { findOneBy: async () => ({ localFolderPath: process.cwd() }) } as never,
      { findOne: async () => entity } as never,
      { find: async () => [] } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        create: (value: Record<string, unknown>) => value,
        save: async (value: Record<string, unknown>) => {
          traces.push(value);
          return value;
        },
        findOne: async () => traces.at(-1),
      } as never,
    );

    const result = await runtime.executeByRefDetailed('project-a', 'lookup', { q: 'hello world' });

    expect(result.output).toMatchObject({ status: 200, body: { received: '/lookup?q=hello+world' } });
    expect(traces[0]).toMatchObject({ source: 'workshop', actor: 'workshop-test', enforcement: 'enforced', status: 'succeeded' });
    expect(JSON.stringify(traces[0])).not.toContain('hello world');
    expect(traces[0]?.resultSummary).toMatchObject({ type: 'object' });
  });

  it('persists a bounded HTTP error summary without remote payload or arbitrary input', async () => {
    const marker = 'PRIVATE_REMOTE_VALUE';
    const server = createServer((_request, response) => {
      response.writeHead(400, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ echo: marker, quoted: '"private"', large: 'x'.repeat(70_000) }));
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    const traces: any[] = [];
    const permissions = (service as any).defaultPermissions();
    permissions.network = { hosts: ['127.0.0.1'], protocols: ['http'], methods: ['GET'], allowPrivate: true, allowRedirects: false };
    permissions.limits.maxOutputBytes = 100_000;
    const entity = {
      parametersSchema: { type: 'object' },
      id: 'error-tool',
      kind: 'custom',
      status: 'ready',
      projectId: 'project-a',
      ref: 'error-tool',
      version: '1.0.0',
      digest: 'owned',
      executor: { type: 'http', method: 'GET', url: `http://127.0.0.1:${address.port}`, headers: {}, query: {}, responseType: 'json', allowRedirects: false },
      permissionManifest: permissions,
    };
    const runtime = new CustomToolRuntimeService(
      { findOneBy: async () => ({ localFolderPath: process.cwd() }) } as any,
      { findOne: async () => entity } as any,
      { find: async () => [] } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {
        create: (value: any) => value,
        save: async (value: any) => {
          traces.push(value);
          return value;
        },
      } as any,
      { findOneBy: async () => ({}) } as any,
    );
    let failure: any;
    try {
      await runtime.executeByRef('project-a', 'error-tool', {});
    } catch (error) {
      failure = error;
    }
    expect(failure?.getResponse?.()).toMatchObject({ code: 'CUSTOM_HTTP_STATUS', status: 400 });
    expect(traces).toHaveLength(1);
    expect(traces[0].error).toMatchObject({ code: 'CUSTOM_HTTP_STATUS', status: 400 });
    expect(JSON.stringify(traces)).not.toContain(marker);
    expect(JSON.stringify(traces).length).toBeLessThan(2000);
  });

  it('executes MCP and composition nodes through controlled project-scoped doubles', async () => {
    const mcpCalls: unknown[] = [];
    const runtime = new CustomToolRuntimeService(
      {} as never,
      { findOne: async ({ where }: { where: { ref: string } }) => ({ id: where.ref, ref: where.ref, projectId: 'project-a' }) } as never,
      {} as never,
      { findOneBy: async () => ({ mcpId: 'mcp-a' }) } as never,
      { findOneBy: async () => ({ id: 'mcp-a', name: 'fixture-mcp' }) } as never,
      {
        listTools: async () => [{ name: 'fixture_mcp_lookup', mcpId: 'mcp-a', sourceName: 'lookup' }],
        executeTool: async (name: string, input: unknown) => {
          mcpCalls.push({ name, input });
          return { found: true };
        },
      } as never,
      {} as never,
      {} as never,
    );
    const context = { input: { query: 'lilka' }, steps: {}, secrets: {}, permittedRefs: new Set(['child']) };
    const mcpOutput = await (runtime as any).executeMcp(
      { type: 'mcp', serverRequirementRef: 'search', remoteToolName: 'lookup', input: { query: '${input.query}' } },
      'project-a',
      'mcp-wrapper',
      context,
    );
    expect(mcpOutput).toEqual({ found: true });
    expect(mcpCalls).toEqual([{ name: 'fixture_mcp_lookup', input: { query: 'lilka' } }]);

    const identities: unknown[] = [];
    (runtime as any).executeEntity = async (_target: unknown, input: unknown, _signal: unknown, _refs: unknown, identity: unknown) => {
      identities.push(identity);
      return input;
    };
    const composition = await (runtime as any).executeComposition(
      {
        type: 'composition',
        nodes: [{ id: 'only', toolRef: 'child', dependsOn: [], retries: 0, input: { value: '${input.query}' } }],
      },
      {},
      process.cwd(),
      'project-a',
      'parent-tool',
      context,
    );
    expect(composition.output).toEqual({ value: 'lilka' });
    expect(identities).toEqual([{ source: 'composition', actor: 'parent-tool' }]);
  });

  it('rejects private HTTP targets unless explicitly declared local', async () => {
    const permissions = {
      network: { hosts: ['127.0.0.1'], protocols: ['http'], methods: ['GET'], allowRedirects: false, allowPrivate: false },
      filesystem: 'none',
      subprocess: false,
      secrets: [],
      limits: { timeoutMs: 1000, memoryMiB: 64, maxInputBytes: 1024, maxOutputBytes: 1024, maxConcurrency: 1 },
    };
    await expect((service as any).assertHttpTarget(new URL('http://127.0.0.1'), permissions)).rejects.toThrow(/Private network target is blocked/);
  });

  it('enforces one JSON stdout value and redacts declared secrets from stderr', async () => {
    const result = await (service as any).spawnJson(
      process.execPath,
      [
        '-e',
        'const chunks=[];process.stdin.on("data",c=>chunks.push(c));process.stdin.on("end",()=>{console.error(process.env.API_TOKEN);console.log(JSON.stringify(JSON.parse(Buffer.concat(chunks))))})',
      ],
      process.cwd(),
      { ok: true },
      { API_TOKEN: 'super-secret-value' },
      5_000,
      1024,
    );
    expect(result.output).toEqual({ ok: true });
    expect(result.stderr).toContain('[REDACTED]');
    expect(result.stderr).not.toContain('super-secret-value');
  });

  it('terminates scripts on timeout, cancellation and output limits with stable error codes', async () => {
    await expect((service as any).spawnJson(process.execPath, ['-e', 'setTimeout(()=>{}, 10000)'], process.cwd(), {}, {}, 100, 1024)).rejects.toThrow(
      'Script exceeded the declared timeout',
    );

    const controller = new AbortController();
    const cancelled = (service as any).spawnJson(process.execPath, ['-e', 'setTimeout(()=>{}, 10000)'], process.cwd(), {}, {}, 5000, 1024, controller.signal);
    setTimeout(() => controller.abort('test cancellation'), 20);
    await expect(cancelled).rejects.toThrow('Script execution was cancelled');

    await expect(
      (service as any).spawnJson(process.execPath, ['-e', 'process.stdout.write("x".repeat(4096))'], process.cwd(), {}, {}, 5000, 1024),
    ).rejects.toThrow('Script output exceeded the declared limit');
  });

  it('rejects invalid input/output schemas and active concurrency before side effects', async () => {
    for (const [schema, value, phase] of [
      [{ type: 'object', required: ['name'] }, {}, 'input'],
      [{ type: 'string' }, { value: true }, 'output'],
    ] as const) {
      try {
        (service as any).assertSchema(schema, value, phase);
        throw new Error('expected schema rejection');
      } catch (error) {
        expect((error as { getResponse: () => unknown }).getResponse()).toMatchObject({ code: `CUSTOM_TOOL_${phase.toUpperCase()}_SCHEMA` });
        expect((error as Error).message).toBe(`Custom tool ${phase} does not match the approved schema`);
      }
    }

    const entity = {
      id: 'busy-tool',
      projectId: 'project-a',
      ref: 'busy',
      kind: 'custom',
      status: 'ready',
      version: '1.0.0',
      digest: 'sha256:busy',
      executor: { type: 'script' },
      permissionManifest: {
        network: { hosts: [], protocols: ['https'], methods: ['GET'], allowRedirects: false, allowPrivate: false },
        filesystem: 'none',
        subprocess: false,
        secrets: [],
        limits: { timeoutMs: 1000, memoryMiB: 64, maxInputBytes: 1024, maxOutputBytes: 1024, maxConcurrency: 1 },
      },
    };
    const deniedTraces: any[] = [];
    const runtime = new CustomToolRuntimeService(
      {} as never,
      { findOne: async () => entity } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { create: (value: unknown) => value, save: async (value: unknown) => deniedTraces.push(value) } as never,
    );
    (runtime as any).activeExecutions.set('project-a:busy', 1);
    await expect(runtime.executeByRef('project-a', 'busy', {})).rejects.toThrow('reached its concurrency limit');
    expect(deniedTraces).toMatchObject([{ status: 'failed', digest: 'sha256:busy' }]);
    expect((runtime as any).activeExecutions.get('project-a:busy')).toBe(1);
  });
});

it('blocks mapped/unspecified/non-public addresses and resolves public IPv6 literals without DNS', async () => {
  for (const address of ['::ffff:127.0.0.1', '::ffff:7f00:1', '::', '0.0.0.0', '100.64.0.1', '224.0.0.1']) {
    expect((service as any).isPrivateAddress(address)).toBe(true);
  }
  const permissions = { network: { protocols: ['http'], hosts: ['::ffff:7f00:1', '2606:4700:4700::1111'], allowPrivate: false } };
  await expect((service as any).assertHttpTarget(new URL('http://[::ffff:127.0.0.1]'), permissions)).rejects.toThrow('Private network');
  expect(await (service as any).assertHttpTarget(new URL('http://[2606:4700:4700::1111]'), permissions)).toBe('2606:4700:4700::1111');
});
