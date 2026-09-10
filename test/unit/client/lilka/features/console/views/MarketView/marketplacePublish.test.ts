import { afterEach, describe, expect, it } from 'bun:test';
import { publishToolArtifact, toolEntityToArtifact } from '@/client/lilka/features/console/views/MarketView/MarketplacePublishDialog';
import type { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { toToolResponse } from '@/server/lilka/tools/inbound/formatters/tool-response.formatter';

const originalFetch = globalThis.fetch;
const originalLocalStorage = globalThis.localStorage;

afterEach(() => {
  globalThis.fetch = originalFetch;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: originalLocalStorage });
});

describe('Marketplace tool publication', () => {
  it('preserves the executable contract when converting a local tool', () => {
    const response = toToolResponse({
      id: 'tool-id',
      name: 'echo',
      ref: 'tool:test/echo',
      displayName: 'Echo',
      runtimeName: 'echo',
      description: 'Echoes input',
      source: 'custom',
      version: '1.2.3',
      parametersSchema: { type: 'object' },
      outputSchema: { type: 'string' },
      executor: { type: 'script', language: 'javascript', source: 'return input' },
      permissionManifest: { filesystem: 'none' },
      compatibility: { platforms: ['darwin'] },
      origin: { type: 'local' },
      kind: 'custom',
      projectId: 'project-1',
      status: 'ready',
      digest: 'digest',
      packRef: null,
      groupId: null,
      group: null,
      descriptionEdited: false,
    } as ToolEntity);
    const artifact = toolEntityToArtifact(response);

    expect(artifact.executor).toEqual({ type: 'script', language: 'javascript', source: 'return input' });
    expect(artifact.outputSchema).toEqual({ type: 'string' });
    expect(artifact.version).toBe('1.2.3');
  });

  it('submits canonical version, license, support and explicit redistribution with a stable idempotency key', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (key: string) => (key === 'lilka:active-tenant-id' ? 'tenant-1' : null) },
    });
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, init });
      if (url.endsWith('/v1/marketplace/submissions')) {
        return new Response(JSON.stringify({ submission: { id: 'submission-1' }, uploadUrl: 'https://storage.test/upload' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === 'https://storage.test/upload') return new Response('', { status: 200 });
      return new Response(JSON.stringify({ id: 'submission-1', status: 'awaiting_moderation' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const publish = () =>
      publishToolArtifact({
        artifact: {
          schemaVersion: 1,
          type: 'tool',
          ref: 'tool:test/echo',
          version: '2.0.0',
          permissions: { filesystem: 'none' },
        },
        type: 'tool',
        priceMinor: 100,
        licenseCode: 'Apache-2.0',
        redistributionAttested: true,
        support: { title: 'Echo', description: 'Echo tool', tags: ['utility'] },
        getAccessToken: async () => 'token',
      });

    await publish();
    await publish();
    const submissions = requests.filter((request) => request.url.endsWith('/v1/marketplace/submissions'));
    const firstBody = JSON.parse(String(submissions[0]?.init?.body));
    expect(firstBody).toMatchObject({
      version: '2.0.0',
      licenseCode: 'Apache-2.0',
      support: { title: 'Echo', description: 'Echo tool', tags: ['utility'] },
      pluginMetadata: { artifactType: 'tool', redistributionAttested: true },
    });
    expect((submissions[0]?.init?.headers as Record<string, string>)['idempotency-key']).toBe(
      (submissions[1]?.init?.headers as Record<string, string>)['idempotency-key'],
    );
  });

  it('surfaces server rejection returned with HTTP 200 instead of reporting publication success', async () => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'tenant-1' } });
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      const body = url.endsWith('/submissions')
        ? { submission: { id: 'rejected-1' }, uploadUrl: 'https://storage.test/upload' }
        : url.endsWith('/confirm')
          ? { status: 'rejected', error: 'Declared artifact version does not match package manifest' }
          : {};
      return Response.json(body);
    }) as typeof fetch;
    await expect(
      publishToolArtifact({
        artifact: { ref: 'tool:test/echo', version: '1.0.0' },
        type: 'tool',
        priceMinor: 100,
        licenseCode: 'MIT',
        redistributionAttested: true,
        support: { title: 'Echo', description: 'Echo', tags: [] },
        getAccessToken: async () => 'token',
      }),
    ).rejects.toThrow('version does not match');
  });

  it('rejects publication without redistribution attestation before any network call', async () => {
    let fetched = false;
    globalThis.fetch = (async () => {
      fetched = true;
      return new Response();
    }) as typeof fetch;

    await expect(
      publishToolArtifact({
        artifact: { ref: 'tool:test/echo', version: '1.0.0' },
        type: 'tool',
        priceMinor: 100,
        licenseCode: 'MIT',
        redistributionAttested: false,
        support: { title: 'Echo', description: 'Echo tool', tags: [] },
        getAccessToken: async () => 'token',
      }),
    ).rejects.toThrow('redistribution rights');
    expect(fetched).toBe(false);
  });
});
