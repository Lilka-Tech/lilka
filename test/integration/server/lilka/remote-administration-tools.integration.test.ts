import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import { RemotePlatformSessionService } from '@/server/lilka/secrets/domain/services/remote-platform-session.service';
import { RemotePlatformTransport } from '@/server/lilka/secrets/domain/services/remote-platform-transport.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { RemoteAdministrationService } from '@/server/lilka/tools/outbound/remote/remote-administration.service';
import { RemoteAdministrationTools } from '@/server/lilka/tools/outbound/tools/lilka/remote-administration.tools';

it('executes registered tools through real HTTP transport with trusted binding, vault indirection and redacted output', async () => {
  const projectId = randomUUID();
  let remoteId = 'remote-project';
  let current = true;
  const requests: any[] = [],
    vaultWrites: any[] = [];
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
          token === RemotePlatformSessionService ? sessions : token === RemotePlatformTransport ? transport : token === LocalSecretVaultService ? vault : null,
      } as any,
    );
    const tools = new Map<string, ToolDefinition>();
    new RemoteAdministrationTools({ register: (name: string, tool: ToolDefinition) => tools.set(name, tool) } as any, admin).registerAll();
    const execute = (name: string, input: any) => tools.get(name)!.execute!(input, undefined, { projectId, memoryPrincipal: 'principal' });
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
    await expect(tools.get('cloud_admin')!.execute!({ action: 'listRuns', __activeProjectId: projectId })).rejects.toThrow();
  } finally {
    if (previous === undefined) delete process.env.LILKA_PLATFORM_API_URL;
    else process.env.LILKA_PLATFORM_API_URL = previous;
    await server.stop(true);
  }
});
