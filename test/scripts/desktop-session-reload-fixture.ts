/** Real API with disposable local PostgreSQL and a synthetic signed session. No OAuth/provider calls. */
import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.env.LILKA_RELOAD_FIXTURE_DIR;
if (!root || !path.isAbsolute(root)) throw new Error('An absolute private fixture directory is required');
const database = new URL(process.env.DATABASE_URL || '');
if (database.hostname !== '127.0.0.1' || database.port !== '55439' || database.pathname !== '/lilka_qa')
  throw new Error('Dedicated local QA database required');
await mkdir(root, { recursive: true, mode: 0o700 });
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_SSL: 'false',
  LILKA_DATA_DIR: root,
  LILKA_COMPACT_LOGS: 'true',
  LILKA_LOG_LEVEL: 'warn',
  API_JWT_SECRET: randomBytes(48).toString('hex'),
  CLOUD_VAULT_MASTER_KEY: randomBytes(32).toString('base64'),
  CLOUD_VAULT_PATH: path.join(root, 'vault'),
  CLOUD_ARTIFACT_PATH: path.join(root, 'artifacts'),
  REDIS_URL: 'redis://127.0.0.1:56389',
});
const { runApiMigrations } = await import('@/server/api/database/data-source');
await runApiMigrations();
const { AppModule } = await import('@/server/api/app.module');
const { CreateNestAppHelper } = await import('@/server/shared/helpers/create-nest-app.helper');
const { DataSource } = await import('typeorm');
const { UserEntity } = await import('@/server/api/users/domain/entities/user.entity');
const { TenantEntity } = await import('@/server/api/tenancy/domain/entities/tenant.entity');
const { TenantMemberEntity } = await import('@/server/api/tenancy/domain/entities/tenant-member.entity');
const { AuthSessionRepository } = await import('@/server/api/auth/domain/repositories/auth-session.repository');
const { generateRefreshToken, hashAuthToken, getRefreshTokenTtlMs, getAccessTokenTtlSeconds } = await import(
  '@/server/api/auth/domain/services/google-id-token-verifier.service'
);
const { ApiAccessTokenService } = await import('@/server/api/auth/domain/services/api-access-token.service');
const app = await CreateNestAppHelper.create(AppModule);
await app.init();
const controlToken = randomBytes(32).toString('hex');
let sessionAvailable = true;
let refreshAvailable = true;
const http = app.getHttpAdapter().getInstance();
http.post('/__qa/session-availability', async (request: any, reply: any) => {
  if (request.headers['x-qa-control'] !== controlToken) return reply.code(403).send({ denied: true });
  if (typeof request.body?.available !== 'boolean') return reply.code(400).send({ invalid: true });
  sessionAvailable = request.body.available;
  refreshAvailable = request.body.available;
  return { available: sessionAvailable };
});
http.addHook('onRequest', async (request: any, reply: any) => {
  if (request.url.split('?')[0].includes('authRouter.refreshSession') && !refreshAvailable) return reply.code(503).send({ error: 'Synthetic refresh outage' });
  if (request.url.split('?')[0] === '/v1/desktop/session' && !sessionAvailable) return reply.code(503).send({ error: 'Synthetic session outage' });
});
const db = app.get(DataSource);
const userId = randomUUID(),
  tenantId = randomUUID(),
  sub = `reload-qa-${randomUUID()}`;
await db.transaction(async (manager) => {
  await manager.insert(UserEntity, { id: userId, externalIdentity: sub, displayName: 'Synthetic reload QA', email: `${sub}@example.invalid` });
  await manager.insert(TenantEntity, { id: tenantId, slug: sub, name: 'Synthetic reload QA', type: 'organization', status: 'active' });
  await manager.insert(TenantMemberEntity, { tenantId, userId, role: 'owner' });
});
const sessions = app.get(AuthSessionRepository);
const sessionFile = path.join(root, 'session.private.json');
const renewSession = async () => {
  const refreshToken = generateRefreshToken();
  await sessions.revokeAllForUser(userId, new Date());
  await sessions.createSession({ userId, tokenHash: hashAuthToken(refreshToken), expiresAt: new Date(Date.now() + getRefreshTokenTtlMs()) });
  const accessToken = await app.get(ApiAccessTokenService).signAccessToken({ sub, name: 'Synthetic reload QA', email: `${sub}@example.invalid` });
  const session = {
    userId,
    tenantId,
    accessToken,
    refreshToken,
    expiresIn: getAccessTokenTtlSeconds(),
    refreshExpiresIn: Math.floor(getRefreshTokenTtlMs() / 1000),
    controlToken,
    apiOrigin: 'http://127.0.0.1:59401',
  };
  await writeFile(sessionFile, JSON.stringify(session), { mode: 0o600 });
  return session;
};
http.post('/__qa/renew-session', async (request: any, reply: any) => {
  if (request.headers['x-qa-control'] !== controlToken) return reply.code(403).send({ denied: true });
  return renewSession();
});
http.post('/__qa/revoke-session', async (request: any, reply: any) => {
  if (request.headers['x-qa-control'] !== controlToken) return reply.code(403).send({ denied: true });
  await sessions.revokeAllForUser(userId, new Date());
  return { revoked: true };
});
http.get('/__qa/session-state', async (request: any, reply: any) => {
  if (request.headers['x-qa-control'] !== controlToken) return reply.code(403).send({ denied: true });
  const [counts] = await db.query(
    'SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE "revokedAt" IS NULL AND "expiresAt">NOW())::int AS active FROM api_auth_session WHERE "userId"=$1',
    [userId],
  );
  return counts;
});
await renewSession();
await app.listen(59401, '127.0.0.1');
console.log(JSON.stringify({ ready: true, origin: 'http://127.0.0.1:59401', syntheticIdentity: true }));
let closing = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    await app.close();
    process.exit(0);
  });
