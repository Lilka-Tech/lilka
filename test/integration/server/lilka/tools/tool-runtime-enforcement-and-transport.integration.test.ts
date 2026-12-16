import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import { RemotePlatformSessionService } from '@/server/lilka/secrets/domain/services/remote-platform-session.service';
import { RemotePlatformTransport } from '@/server/lilka/secrets/domain/services/remote-platform-transport.service';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { RemoteTranscriptionService } from '@/server/lilka/tools/application/services/remote-transcription.service';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import { AudioPromptController } from '@/server/lilka/tools/inbound/controllers/audio-prompt.controller';
import { RemoteAdministrationService } from '@/server/lilka/tools/outbound/remote/remote-administration.service';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';

describe('Custom tool runtime enforcement', () => {
  let root: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-enforcement-'));
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function fixture(code: string) {
    const traces: any[] = [];
    const entity = {
      id: 'tool-script',
      kind: 'custom',
      status: 'ready',
      projectId: 'project-a',
      ref: 'script',
      runtimeName: 'script_local',
      version: '1.0.0',
      digest: 'sha256:test',
      name: 'Script',
      description: 'Owned test',
      executor: { type: 'script', runtime: 'python', entrypoint: 'main.py', files: { 'main.py': code } },
      parametersSchema: { type: 'object' },
      outputSchema: null,
      compatibility: { enforcement: { darwin: 'enforced', linux: 'enforced' } },
      permissionManifest: {
        network: { hosts: [], protocols: [], methods: [], allowRedirects: false, allowPrivate: false },
        filesystem: 'none',
        subprocess: false,
        secrets: [],
        limits: { timeoutMs: 1500, memoryMiB: 256, maxInputBytes: 1024, maxOutputBytes: 4096, maxConcurrency: 1 },
      },
    };
    const entities: any[] = [entity];
    const service = new CustomToolRuntimeService(
      { findOneBy: async () => ({ localFolderPath: root }) } as never,
      { findOne: async ({ where }: any) => entities.find((item) => (where.ref ? item.ref === where.ref : item.id === where.id)) } as never,
      { find: async () => [] } as never,
      {} as never,
      {} as never,
      {} as never,
      new WorkspaceCommandSafetyService(),
      {
        create: (x: any) => x,
        save: async (x: any) => {
          traces.push(x);
          return x;
        },
        findOne: async () => traces.at(-1),
      } as never,
    );
    return { service, entity, traces, entities };
  }

  test('records observed degraded script execution despite a false enforced declaration', async () => {
    const { service, traces } = fixture('import json\nprint(json.dumps({"ok":True}))');
    const result = await service.executeByRefDetailed('project-a', 'script', {});
    expect(result.output).toEqual({ ok: true });
    expect(result.trace.enforcement).toBe('degraded');
    expect(traces[0].status).toBe('succeeded');
  });

  test('keeps failed and cancelled script traces degraded', async () => {
    const failed = fixture('raise RuntimeError("controlled-script-failure")');
    await expect(failed.service.executeByRefDetailed('project-a', 'script', {})).rejects.toThrow();
    expect(failed.traces[0]).toMatchObject({ enforcement: 'degraded', status: 'failed' });
    const cancelled = fixture('import time\ntime.sleep(10)');
    const abort = new AbortController();
    const running = cancelled.service.executeByRefDetailed('project-a', 'script', {}, abort.signal);
    setTimeout(() => abort.abort(), 100);
    await expect(running).rejects.toThrow('cancelled');
    expect(cancelled.traces[0]).toMatchObject({ enforcement: 'degraded', status: 'cancelled' });
  });

  test('does not start a script when cancellation was already requested', async () => {
    const marker = join(root, 'preabort-marker');
    const { service, traces } = fixture(`open(${JSON.stringify(marker)}, "w").write("ran")\nprint("{}")`);
    const abort = new AbortController();
    abort.abort();
    await expect(service.executeByRefDetailed('project-a', 'script', {}, abort.signal)).rejects.toThrow('cancelled');
    expect(existsSync(marker)).toBe(false);
    expect(traces[0]).toMatchObject({ enforcement: 'degraded', status: 'cancelled' });
  });

  test('propagates observed degradation through nested compositions on success and failure', async () => {
    for (const fail of [false, true]) {
      const fixtureCase = fixture(fail ? 'raise RuntimeError("controlled failure")' : 'print("{}")');
      const { service, entity, traces, entities } = fixtureCase;
      for (const [ref, target] of [
        ['inner', 'script'],
        ['outer', 'inner'],
      ])
        entities.push({
          ...entity,
          id: ref,
          ref,
          runtimeName: ref,
          executor: { type: 'composition', nodes: [{ id: 'node', toolRef: target, dependsOn: [], retries: 0 }] },
        });
      if (fail) await expect(service.executeByRefDetailed('project-a', 'outer', {})).rejects.toThrow();
      else await service.executeByRefDetailed('project-a', 'outer', {});
      expect(traces).toHaveLength(3);
      for (const trace of traces) expect(trace).toMatchObject({ enforcement: 'degraded', status: fail ? 'failed' : 'succeeded' });
    }
  });
});

describe('Remote administration tools and transcription upload HTTP transport', () => {
  it('executes registered tools through real HTTP transport with trusted binding, vault indirection and redacted output', async () => {
    const projectId = randomUUID();
    let remoteId = 'remote-project';
    let current = true;
    const requests: any[] = [];
    const vaultWrites: any[] = [];
    const server = Bun.serve({
      port: 0,
      fetch: async (request) => {
        const url = new URL(request.url);
        const body = request.method === 'GET' ? undefined : await request.json();
        requests.push({
          path: url.pathname,
          method: request.method,
          input: url.searchParams.get('input'),
          body,
          auth: request.headers.get('authorization'),
          tenant: request.headers.get('x-lilka-tenant-id'),
          idempotencyKey: request.headers.get('idempotency-key'),
        });
        if (url.pathname === '/v1/webhooks' && request.method === 'GET')
          return Response.json([
            { id: 'owned', projectId: 'remote-project', secretHash: 'HASH' },
            { id: 'foreign', projectId: 'other-project' },
          ]);
        if (url.pathname === '/v1/webhooks' && request.method === 'POST')
          return Response.json({ endpoint: { id: 'owned', projectId: 'remote-project', secretHash: 'HASH' }, secret: 'SIGNING_VALUE' });
        if (url.pathname.endsWith('listUserSecrets')) return Response.json({ result: { data: [{ id: 'personal-owned', name: 'PERSONAL' }] } });
        if (url.pathname.endsWith('shareSecret')) return Response.json({ result: { data: { id: 'share' } } });
        if (url.pathname.endsWith('listSecretShares')) return Response.json({ result: { data: [] } });
        if (url.pathname.endsWith('/test')) return Response.json({ canonicalInput: { text: 'SENSITIVE_PREVIEW' } });
        if (url.pathname.endsWith('listProjectSecrets')) return Response.json({ result: { data: [{ id: 'secret-id', name: 'KEY' }] } });
        if (url.pathname.endsWith('createProjectSecret')) return Response.json({ result: { data: { id: 'secret-id' } } });
        if (url.pathname === '/v1/cloud/secrets/maintenance-status')
          return Response.json({
            counts: { reserved: 2, promoted: 3, retired: 4 },
            cleanupFailures: 1,
            lastCheckedAt: null,
            vaultRef: 'PRIVATE_REF',
            value: 'NEVER_RETURN',
          });
        if (url.pathname === '/v1/cloud/secrets')
          return Response.json(
            request.method === 'GET'
              ? [{ id: 'cloud-secret', name: 'WORKER_KEY', status: 'active' }]
              : { id: 'cloud-secret', name: 'WORKER_KEY', value: 'NEVER_RETURN', vaultRef: 'PRIVATE_REF' },
          );
        if (url.pathname === '/v1/cloud/runs')
          return Response.json([
            { id: 'run', trigger: { projectId: 'remote-project', payload: { key: 'sensitive' } } },
            { id: 'other', trigger: { projectId: 'other-project' } },
          ]);
        return Response.json({ ok: true });
      },
    });
    const previous = process.env.LILKA_PLATFORM_API_URL;
    process.env.LILKA_PLATFORM_API_URL = server.url.origin;
    try {
      const snapshot = { principalId: 'principal', remoteUserId: 'principal', tenantId: 'tenant', accessToken: 'TRUSTED_SESSION', generation: 1 };
      const sessions = {
        capture: async () => snapshot,
        assertCurrent: async () => {
          if (!current) throw new Error('account changed');
        },
      };
      const transport = new RemotePlatformTransport(sessions as any);
      const vault = {
        revealUserProjectSecret: async (...args: any[]) => {
          expect(args).toEqual(['principal', projectId, 'local-ref']);
          return 'LOCAL_VALUE';
        },
        createUserProjectSecret: async (...args: any[]) => {
          vaultWrites.push(args);
          return { id: 'credential-ref', name: args[2] };
        },
      };
      const admin = new RemoteAdministrationService(
        { findOneBy: async () => ({ id: projectId, remoteId, syncEnabled: true, ownerId: 'principal' }) } as any,
        {
          get: (token: any) =>
            token === RemotePlatformSessionService
              ? sessions
              : token === RemotePlatformTransport
                ? transport
                : token === LocalSecretVaultService
                  ? vault
                  : null,
        } as any,
      );
      const groupFor = { cloud_admin: 'cloud', webhook_admin: 'webhook', managed_secret_admin: 'secret' } as const;
      const execute = (name: keyof typeof groupFor, input: any) => admin.execute(projectId, groupFor[name], input, 'principal');
      expect(await execute('webhook_admin', { action: 'list' })).toEqual([{ id: 'owned', projectId: 'remote-project' }]);
      const created = await execute('webhook_admin', { action: 'create', deploymentRevisionId: 'revision' });
      expect(JSON.stringify(created)).not.toContain('SIGNING_VALUE');
      expect(JSON.stringify(created)).not.toContain('HASH');
      expect(created).toMatchObject({ credentialRef: 'credential-ref' });
      expect(vaultWrites[0][3]).toBe('SIGNING_VALUE');
      expect(requests.at(-1).body.projectId).toBe('remote-project');
      expect(requests.at(-1).auth).toBe('Bearer TRUSTED_SESSION');
      await execute('managed_secret_admin', { action: 'create', name: 'KEY', localSecretRef: 'local-ref' });
      expect(requests.at(-1).body).toEqual({ name: 'KEY', projectId: 'remote-project', value: 'LOCAL_VALUE' });
      expect(await execute('cloud_admin', { action: 'listRuns' })).toEqual([{ id: 'run', trigger: { projectId: 'remote-project' } }]);
      await execute('managed_secret_admin', { action: 'share', scope: 'user', secretId: 'personal-owned', granteeUserId: 'colleague' });
      expect(requests.at(-1).body).toEqual({ secretId: 'personal-owned', granteeUserId: 'colleague' });
      expect(requests.at(-1).path).toBe('/trpc/projectSecretRouter.shareSecret');
      await expect(execute('managed_secret_admin', { action: 'share', scope: 'project', secretId: 'secret-id', granteeUserId: 'colleague' })).rejects.toThrow();
      await expect(execute('managed_secret_admin', { action: 'share', scope: 'user', secretId: 'foreign', granteeUserId: 'colleague' })).rejects.toThrow(
        'not owned',
      );
      expect(await execute('webhook_admin', { action: 'preview', id: 'owned', payload: {} })).toEqual({ valid: true, mappedKeys: ['text'] });
      expect(await execute('cloud_admin', { action: 'getSecretMaintenanceStatus' })).toEqual({
        counts: { reserved: 2, promoted: 3, retired: 4 },
        cleanupFailures: 1,
        lastCheckedAt: null,
      });
      expect(requests.at(-1).tenant).toBe('tenant');
      expect(requests.at(-1).method).toBe('GET');
      await expect(execute('cloud_admin', { action: 'getSecretMaintenanceStatus', tenantId: 'forged' })).rejects.toThrow();
      expect(await execute('cloud_admin', { action: 'listSecrets' })).toEqual([{ id: 'cloud-secret', name: 'WORKER_KEY', status: 'active' }]);
      expect(await execute('cloud_admin', { action: 'createSecret', name: 'WORKER_KEY', localSecretRef: 'local-ref' })).toEqual({
        id: 'cloud-secret',
        name: 'WORKER_KEY',
      });
      expect(requests.at(-1).path).toBe('/v1/cloud/secrets');
      expect(requests.at(-1).body).toEqual({ name: 'WORKER_KEY', value: 'LOCAL_VALUE' });
      await execute('cloud_admin', { action: 'rotateSecret', secretId: 'cloud-secret', localSecretRef: 'local-ref' });
      expect(requests.at(-1).path).toBe('/v1/cloud/secrets/cloud-secret/rotate');
      expect(requests.at(-1).body).toEqual({ value: 'LOCAL_VALUE' });
      await execute('cloud_admin', { action: 'revokeSecret', secretId: 'cloud-secret' });
      expect(requests.at(-1).path).toBe('/v1/cloud/secrets/cloud-secret/revoke');
      await execute('cloud_admin', { action: 'createRevision', id: 'deployment', artifactDigest: 'sha256:fixture', bindings: { WORKER_KEY: 'cloud-secret' } });
      expect(requests.at(-1).body.bindings).toEqual({ WORKER_KEY: 'cloud-secret' });
      await expect(execute('cloud_admin', { action: 'createSecret', name: 'WORKER_KEY', value: 'plaintext' })).rejects.toThrow();
      const requestKey = 'x'.repeat(200);
      await execute('cloud_admin', { action: 'createRun', deploymentId: 'deployment', requestKey });
      const firstKey = requests.at(-1).idempotencyKey;
      expect(firstKey.length).toBeLessThanOrEqual(200);
      expect(firstKey).toMatch(/^desktop:[a-f0-9]{64}$/);
      await execute('cloud_admin', { action: 'createRun', deploymentId: 'deployment', requestKey });
      expect(requests.at(-1).idempotencyKey).toBe(firstKey);
      expect(requests.at(-1).body.projectId).toBe('remote-project');
      const count = requests.length;
      await expect(execute('webhook_admin', { action: 'list', tenantId: 'forged', accessToken: 'forged' })).rejects.toThrow();
      await expect(execute('managed_secret_admin', { action: 'create', name: 'KEY', value: 'plaintext' })).rejects.toThrow();
      await expect(execute('webhook_admin', { action: 'disable', id: 'foreign' })).rejects.toThrow('active remote project');
      expect(requests.length).toBe(count + 1);
      current = false;
      await expect(execute('cloud_admin', { action: 'getSecretMaintenanceStatus' })).rejects.toThrow('account changed');
      await expect(execute('cloud_admin', { action: 'listRuns' })).rejects.toThrow('account changed');
      remoteId = '';
      current = true;
      await expect(execute('cloud_admin', { action: 'listRuns' })).rejects.toThrow('remote binding');
      await expect(admin.execute(projectId, 'cloud', { action: 'listRuns', __activeProjectId: projectId }, 'principal')).rejects.toThrow();
    } finally {
      if (previous === undefined) delete process.env.LILKA_PLATFORM_API_URL;
      else process.env.LILKA_PLATFORM_API_URL = previous;
      await server.stop(true);
    }
  });

  it('uploads a voice prompt through the product route using the configured provider without local transcription', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-provider-upload-'));
    const previousDirectory = process.env.LILKA_DATA_DIR;
    process.env.LILKA_DATA_DIR = directory;
    let received: { model: unknown; language: unknown; auth: string | null; file: string } | undefined;
    const provider = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(request) {
        expect(new URL(request.url).pathname).toBe('/v1/audio/transcriptions');
        const form = await request.formData();
        received = {
          model: form.get('model'),
          language: form.get('language'),
          auth: request.headers.get('authorization'),
          file: await (form.get('file') as File).text(),
        };
        return Response.json({ text: 'Transcrição da fixture.', language: 'pt' });
      },
    });
    const app = Fastify();
    try {
      const remote = new RemoteTranscriptionService({
        findById: async () => ({ baseUrl: `${provider.url}v1`, apiKey: 'fixture-primary', credentials: [{ id: 'selected-key', apiKey: 'fixture-selected' }] }),
      } as never);
      const service = new TranscriptionService(
        { validatePath: async (path: string) => path } as never,
        {
          execute: async () => ({
            transcriptionModelId: 'selected-model',
            transcriptionCredentialId: 'selected-key',
            transcriptionLanguage: 'pt-BR',
          }),
        } as never,
        remote,
        {
          getRepository: () => ({
            findOne: async () => ({
              id: 'selected-model',
              name: 'speech-fixture',
              interactionKind: 'transcription',
              provider: { id: 'selected-provider', name: ProviderName.OPENAI_COMPATIBLE },
            }),
          }),
        } as never,
      );
      (service as any).prepareAudioForWhisper = () => {
        throw new Error('Local transcription must not run');
      };
      await new AudioPromptController({ httpAdapter: { getInstance: () => app } } as never, service).onModuleInit();
      const response = await app.inject({
        method: 'POST',
        url: '/api/audio-prompts?transcribe=true',
        headers: { 'content-type': 'audio/webm' },
        payload: Buffer.from('synthetic-audio-fixture'),
      });
      expect(response.statusCode).toBe(201);
      expect(response.json()).toMatchObject({ transcript: 'Transcrição da fixture.', model: 'speech-fixture', language: 'pt' });
      expect(received).toEqual({ model: 'speech-fixture', language: 'pt', auth: 'Bearer fixture-selected', file: 'synthetic-audio-fixture' });
      expect(response.body).not.toContain('fixture-selected');
    } finally {
      await app.close();
      provider.stop(true);
      if (previousDirectory === undefined) delete process.env.LILKA_DATA_DIR;
      else process.env.LILKA_DATA_DIR = previousDirectory;
      await rm(directory, { recursive: true, force: true });
    }
  });
});
