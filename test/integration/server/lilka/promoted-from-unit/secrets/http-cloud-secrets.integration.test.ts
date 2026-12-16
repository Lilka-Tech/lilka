import { expect, it } from 'bun:test';
import { createServer } from 'node:http';
import { LinkVerificationService } from '@/server/lilka/secrets/domain/services/link-verification.service';
import { RemotePlatformSessionService } from '@/server/lilka/secrets/domain/services/remote-platform-session.service';
import { RemotePlatformTransport } from '@/server/lilka/secrets/domain/services/remote-platform-transport.service';
import { SecretRuntimeResolverService } from '@/server/lilka/secrets/domain/services/secret-runtime-resolver.service';
import { HttpCloudSecretsAdapter } from '@/server/lilka/secrets/outbound/adapters/http-cloud-secrets.adapter';

async function fixture() {
  let revealFault: 'malformed' | 'forbidden' | undefined;
  let projectBinding = { remoteId: 'remote-project', syncEnabled: true, ownerId: 'local-account' };
  let principal = 'local-account',
    deny = false,
    revealStatus = 200;
  let release: (() => void) | undefined;
  let entered: (() => void) | undefined;
  let hold: Promise<void> | undefined;
  const calls: any[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const url = new URL(req.url!, 'http://fixture');
    const input = req.method === 'POST' ? JSON.parse(Buffer.concat(chunks).toString() || 'null') : JSON.parse(url.searchParams.get('input') || 'null');
    calls.push({
      path: url.pathname,
      input,
      tenant: req.headers['x-lilka-tenant-id'],
      authenticated: req.headers.authorization === 'Bearer synthetic-session',
    });
    res.setHeader('content-type', 'application/json');
    if (url.pathname === '/v1/desktop/session') {
      res.end(JSON.stringify({ principalId: 'external-subject', userId: 'local-account', tenantId: req.headers['x-lilka-tenant-id'] }));
      return;
    }
    if (deny) {
      res.statusCode = 403;
      res.end('{}');
      return;
    }
    if (url.pathname.includes('reveal')) {
      entered?.();
      if (hold) await hold;
      res.statusCode = revealStatus;
      if (revealFault === 'malformed') {
        res.end('invalid-json');
        return;
      }
      if (revealFault === 'forbidden') {
        res.end(JSON.stringify({ error: { data: { code: 'FORBIDDEN', httpStatus: 500 } } }));
        return;
      }
      res.end(
        JSON.stringify(
          revealStatus >= 500
            ? { error: { data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: revealStatus } } }
            : { result: { data: { value: `remote-${input.secretId}` } } },
        ),
      );
      return;
    }
    const scope = url.pathname.includes('listProjectSecrets')
      ? 'project'
      : url.pathname.includes('listUserProjectSecrets')
        ? 'user-project'
        : url.pathname.includes('listSecretsSharedWithMe')
          ? 'shared'
          : 'user';
    if (scope === 'project' || scope === 'user-project') expect(input).toEqual({ projectId: 'remote-project' });
    res.end(
      JSON.stringify({
        result: {
          data: [
            {
              id: scope,
              secretId: scope,
              name: scope === 'project' ? 'PROJECT_KEY' : scope === 'user-project' ? 'USER_PROJECT_KEY' : scope === 'shared' ? 'SHARED_KEY' : 'USER_KEY',
              status: 'active',
              version: 3,
            },
          ],
        },
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const oldOrigin = process.env.LILKA_PLATFORM_API_URL;
  process.env.LILKA_PLATFORM_API_URL = `http://127.0.0.1:${(server.address() as any).port}`;
  const sessions = new RemotePlatformSessionService({ execute: async () => ({ activeAccountId: principal }) } as any);
  const transport = new RemotePlatformTransport(sessions);
  const adapter = new HttpCloudSecretsAdapter(sessions, transport, {
    findOneBy: async () => ({ ...projectBinding }),
  } as any);
  const values = new Map<string, string>();
  const cache = {
    store: async (key: string, id: string, value: string) => {
      values.set(`${key}/${id}`, value);
    },
    read: async (key: string, id: string) => values.get(`${key}/${id}`) ?? null,
    evict: async (key: string, id: string) => {
      values.delete(`${key}/${id}`);
    },
  };
  const links = new LinkVerificationService(adapter, cache as any);
  await sessions.syncSession({ accessToken: 'synthetic-session', tenantId: 'tenant-a', clientRevision: 1 });
  return {
    sessions,
    adapter,
    links,
    calls,
    values,
    setProjectBinding: (value: typeof projectBinding) => {
      projectBinding = value;
    },
    setPrincipal: (value: string) => {
      principal = value;
    },
    setDenied: () => {
      deny = true;
    },
    setRevealFault: (kind: 'malformed' | 'forbidden') => {
      revealStatus = 500;
      revealFault = kind;
    },
    setRevealStatus: (status: number) => {
      revealStatus = status;
    },
    holdReveal: () => {
      hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      return new Promise<void>((resolve) => {
        entered = resolve;
      });
    },
    release: () => release?.(),
    close: async () => {
      release?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (oldOrigin === undefined) delete process.env.LILKA_PLATFORM_API_URL;
      else process.env.LILKA_PLATFORM_API_URL = oldOrigin;
    },
  };
}
it('uses real HTTP, authenticated tenant headers, local-to-remote binding and all four managed runtime scopes; read survives downgrade', async () => {
  const f = await fixture();
  try {
    const local = {
      resolvePrincipalId: async () => 'local-account',
      resolveUserProjectByName: async (_: string, __: string, name: string) => (name === 'LOCAL_KEY' ? 'ordinary-local' : null),
    };
    const resolver = new SecretRuntimeResolverService(f.adapter, f.links, local as any, undefined, f.sessions);
    const result = await resolver.resolveEnv(
      {
        project: '${PROJECT_KEY}',
        personalProject: '${USER_PROJECT_KEY}',
        user: '${USER_KEY}',
        shared: '${SHARED_KEY}',
        local: '${LOCAL_KEY}',
        literal: 'ordinary-env',
      },
      { userId: 'local-account', projectId: 'local-project' },
    );
    expect(result).toEqual({
      env: {
        project: 'remote-project',
        personalProject: 'remote-user-project',
        user: 'remote-user',
        shared: 'remote-shared',
        local: 'ordinary-local',
        literal: 'ordinary-env',
      },
      unresolved: [],
    });
    expect(f.calls.every((call) => call.authenticated && call.tenant === 'tenant-a')).toBe(true);
    expect([...f.values.keys()].every((key) => key.startsWith('managed:tenant-a:local-account:'))).toBe(true);
    expect(await f.adapter.verifyUserAccess('local-account')).toMatchObject({ entitled: false, readAllowed: true });
  } finally {
    await f.close();
  }
});
it('never falls back to cached plaintext after revocation or a 403 reveal', async () => {
  const f = await fixture();
  try {
    expect(await f.links.downloadAndCacheUserSecret('local-account', 'user')).toBe('remote-user');
    f.setRevealStatus(403);
    await expect(f.links.downloadAndCacheUserSecret('local-account', 'user')).rejects.toThrow('denied');
    expect(f.values.size).toBe(0);
    f.setDenied();
    await expect(f.links.downloadAndCacheUserSecret('local-account', 'user')).rejects.toThrow();
    expect(f.values.size).toBe(0);
  } finally {
    await f.close();
  }
});
for (const change of ['account', 'tenant'])
  it(`discards a plaintext response and cache when ${change} changes during HTTP`, async () => {
    const f = await fixture();
    try {
      const entered = f.holdReveal();
      const pending = f.links.downloadAndCacheUserSecret('local-account', 'user');
      const outcome = pending.then(
        () => null,
        (error) => error,
      );
      await entered;
      if (change === 'account') f.setPrincipal('another-account');
      else await f.sessions.syncSession({ accessToken: 'synthetic-session', tenantId: 'tenant-b', clientRevision: 2 });
      f.release();
      expect((await outcome)?.message).toContain('identity changed');
      expect(f.values.size).toBe(0);
    } finally {
      await f.close();
    }
  });
it('a late old UI sync cannot restore a cleared session, and local vault remains usable while signed out', async () => {
  const f = await fixture();
  try {
    await f.sessions.syncSession({ accessToken: null, tenantId: null, clientRevision: 3 });
    expect(await f.sessions.syncSession({ accessToken: 'synthetic-session', tenantId: 'tenant-a', clientRevision: 2 })).toEqual({ ready: false });
    expect(await f.sessions.syncSession({ accessToken: 'synthetic-session', tenantId: 'tenant-a' })).toEqual({ ready: false });
    await expect(f.sessions.capture()).rejects.toThrow();
    const resolver = new SecretRuntimeResolverService(
      f.adapter,
      f.links,
      { resolvePrincipalId: async () => 'local-account', resolveUserProjectByName: async () => 'ordinary-local' } as any,
      undefined,
      f.sessions,
    );
    expect((await resolver.resolveEnv({ key: '${LOCAL_KEY}' }, { userId: 'local-account', projectId: 'local-project' })).env.key).toBe('ordinary-local');
  } finally {
    await f.close();
  }
});

it('uses cached plaintext only for a transient reveal failure after fresh read authorization', async () => {
  const f = await fixture();
  try {
    expect(await f.links.downloadAndCacheUserSecret('local-account', 'user')).toBe('remote-user');
    f.setRevealStatus(503);
    expect(await f.links.downloadAndCacheUserSecret('local-account', 'user')).toBe('remote-user');
    expect(f.values.size).toBe(1);
  } finally {
    await f.close();
  }
});

it('evicts a just-written value if the session is cleared during asynchronous cache persistence', async () => {
  const f = await fixture();
  try {
    let cached: string | null = null;
    const links = new LinkVerificationService(f.adapter, {
      store: async (_key: string, _id: string, value: string) => {
        cached = value;
        await f.sessions.syncSession({ accessToken: null, tenantId: null, clientRevision: 5 });
      },
      evict: async () => {
        cached = null;
      },
      read: async () => cached,
    } as any);
    await expect(links.downloadAndCacheUserSecret('local-account', 'user')).rejects.toThrow('identity changed');
    expect(cached).toBeNull();
  } finally {
    await f.close();
  }
});

it('discards a reveal and cache when the local project is rebound during HTTP', async () => {
  const f = await fixture();
  try {
    const entered = f.holdReveal();
    const outcome = f.links.downloadAndCache('local-project', 'project').then(
      () => null,
      (error) => error,
    );
    await entered;
    f.setProjectBinding({ remoteId: 'another-remote-project', syncEnabled: true, ownerId: 'local-account' });
    f.release();
    expect((await outcome)?.message).toContain('project binding changed');
    expect(f.values.size).toBe(0);
  } finally {
    await f.close();
  }
});

for (const fault of ['malformed', 'forbidden'] as const)
  it(`does not reuse cached plaintext for a ${fault} tRPC 500 response`, async () => {
    const f = await fixture();
    try {
      expect(await f.links.downloadAndCacheUserSecret('local-account', 'user')).toBe('remote-user');
      f.setRevealFault(fault);
      await expect(f.links.downloadAndCacheUserSecret('local-account', 'user')).rejects.toThrow();
      expect(f.values.size).toBe(0);
    } finally {
      await f.close();
    }
  });
