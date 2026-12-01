/** PostgreSQL persistence/races with synthetic verified identity; never proves Google login. */
import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AuthSessionEntity } from '@/server/api/auth/domain/entities/auth-session.entity';
import { DesktopSignInEntity } from '@/server/api/auth/domain/entities/desktop-sign-in.entity';
import { hashAuthToken } from '@/server/api/auth/domain/services/auth-token.helpers';
import { DesktopSignInService } from '@/server/api/auth/domain/services/desktop-sign-in.service';
import { GoogleIdTokenVerifierService } from '@/server/api/auth/domain/services/google-id-token-verifier.service';
import { RefreshAuthSessionUseCase } from '@/server/api/auth/domain/use-cases/refresh-auth-session.use-case';
import { TypeOrmAuthSessionRepository } from '@/server/api/auth/outbound/adapters/typeorm-auth-session.repository';
import { UserEntity } from '@/server/api/users/domain/entities/user.entity';

const provision = await Bun.file(`${process.env.CLOUD_FIXTURE_OUTPUT}/provision.json`).json();
if (provision.fixture !== true || !process.env.DATABASE_URL) throw Error('Isolated fixture required');
const db = await new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
  entities: [DesktopSignInEntity, AuthSessionEntity, UserEntity],
  synchronize: false,
}).initialize();
const logger = { info: () => {}, warn: () => {}, error: () => {} } as any;
const rows = db.getRepository(DesktopSignInEntity);
const verifier = randomBytes(40).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
let requestId: string | undefined;
const token = `fixture-refresh-${randomBytes(32).toString('hex')}`;
try {
  const google = new GoogleIdTokenVerifierService(logger);
  const service = new DesktopSignInService(rows, google, {
    executeVerifiedIdentity: async () => ({ fixture: true }),
  } as any);
  const started = await service.start({ codeChallenge: challenge });
  requestId = started.requestId;
  await assert.rejects(() =>
    service.complete({
      requestId: requestId!,
      credential: 'invalid.fixture.token',
    }),
  );
  assert.equal((await rows.findOneByOrFail({ id: requestId })).state, 'pending');
  await assert.rejects(() => service.exchange({ requestId: requestId!, codeVerifier: 'x'.repeat(54) }));
  assert.equal((await service.exchange({ requestId, codeVerifier: verifier })).ready, false);
  // Explicit fixture handoff bypasses Google verification only to exercise atomic PKCE persistence.
  await rows.update(
    { id: requestId },
    {
      state: 'completed',
      identity: {
        externalIdentity: provision.externalIdentity,
        email: 'fixture@example.invalid',
        displayName: 'Fixture',
        avatarUrl: null,
      },
    },
  );
  const exchanges = await Promise.allSettled([
    service.exchange({ requestId, codeVerifier: verifier }),
    service.exchange({ requestId, codeVerifier: verifier }),
  ]);
  assert.equal(exchanges.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(exchanges.filter((x) => x.status === 'rejected').length, 1);
  await assert.rejects(() => service.exchange({ requestId: requestId!, codeVerifier: verifier }));
  const repository = new TypeOrmAuthSessionRepository(db.getRepository(AuthSessionEntity));
  await repository.createSession({
    userId: provision.userId,
    tokenHash: hashAuthToken(token),
    expiresAt: new Date(Date.now() + 60000),
  });
  const refresh = new RefreshAuthSessionUseCase(logger, repository, {
    signAccessToken: async () => 'synthetic-fixture-access-not-jwt',
  } as any);
  const results = await Promise.allSettled([refresh.execute(token), refresh.execute(token)]);
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(results.filter((x) => x.status === 'rejected').length, 1);
  await assert.rejects(() => refresh.execute(token));
  console.log(
    JSON.stringify({
      postgres: true,
      invalidGoogleTokenRejected: true,
      pkceMismatchRejected: true,
      pending: true,
      exchangeConcurrentWinners: 1,
      exchangeReplayRejected: true,
      refreshConcurrentWinners: 1,
      refreshReplayRejected: true,
      googleLoginProven: false,
    }),
  );
} finally {
  if (requestId) await rows.delete({ id: requestId });
  // Dedicated identity only: revoke fixture refresh sessions, including the rotated token.
  await db.getRepository(AuthSessionEntity).delete({ userId: provision.userId });
  await db.destroy();
}
