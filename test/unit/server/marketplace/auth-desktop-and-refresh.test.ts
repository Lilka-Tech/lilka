import { describe, expect, it } from 'bun:test';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AuthSessionEntity } from '@/server/api/auth/domain/entities/auth-session.entity';
import { DesktopSignInEntity } from '@/server/api/auth/domain/entities/desktop-sign-in.entity';
import { hashAuthToken } from '@/server/api/auth/domain/services/auth-token.helpers';
import { DesktopSignInService } from '@/server/api/auth/domain/services/desktop-sign-in.service';
import { verifiedGoogleIdentityFromClaims } from '@/server/api/auth/domain/services/google-id-token-verifier.service';
import { RefreshAuthSessionUseCase } from '@/server/api/auth/domain/use-cases/refresh-auth-session.use-case';
import { DesktopSignInController } from '@/server/api/auth/inbound/controllers/desktop-sign-in.controller';
import { TypeOrmAuthSessionRepository } from '@/server/api/auth/outbound/adapters/typeorm-auth-session.repository';
import { UserEntity } from '@/server/api/users/domain/entities/user.entity';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

async function fixture() {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [DesktopSignInEntity],
    synchronize: true,
  }).initialize();
  const rows = db.getRepository(DesktopSignInEntity);
  let verified = 0;
  let issued = 0;
  const identity = {
    externalIdentity: 'fixture-external',
    email: 'fixture@example.invalid',
    displayName: 'Fixture',
    avatarUrl: null,
  };
  const service = new DesktopSignInService(
    rows,
    {
      verify: async () => {
        verified++;
        return identity;
      },
    } as any,
    {
      executeVerifiedIdentity: async (value: any) => {
        expect(value).toEqual(identity);
        issued++;
        return {
          accessToken: 'synthetic-api',
          refreshToken: 'synthetic-refresh',
          user: { sub: value.externalIdentity },
          expiresIn: 900,
          refreshExpiresIn: 600,
        };
      },
    } as any,
  );
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return {
    db,
    rows,
    service,
    verifier,
    challenge,
    counts: () => ({ verified, issued }),
  };
}

describe('DesktopSignInService & Google claims', () => {
  it('requires strict verified Google claims before creating a trusted identity', () => {
    const valid = {
      sub: 'subject',
      email: 'fixture@example.invalid',
      email_verified: true,
    };
    expect(verifiedGoogleIdentityFromClaims(valid)).toMatchObject({
      externalIdentity: 'subject',
      email: valid.email,
    });
    for (const invalid of [
      { ...valid, email_verified: false },
      { ...valid, email_verified: undefined },
      { ...valid, email_verified: 'true' },
      { ...valid, email: '' },
      { ...valid, sub: '' },
    ])
      expect(() => verifiedGoogleIdentityFromClaims(invalid as any)).toThrow();
  });

  it('persists only verified claims, requires PKCE, and consumes one completed handoff across concurrent exchanges', async () => {
    const f = await fixture();
    try {
      const start = await f.service.start({ codeChallenge: f.challenge });
      expect(start.requestId.length).toBe(43);
      expect(Date.parse(start.expiresAt) - Date.now()).toBeLessThanOrEqual(300000);
      expect(await f.service.exchange({ requestId: start.requestId, codeVerifier: f.verifier })).toEqual({ ready: false });
      await expect(f.service.exchange({ requestId: start.requestId, codeVerifier: randomBytes(32).toString('base64url') })).rejects.toThrow('verifier');
      const complete = await Promise.allSettled([
        f.service.complete({ requestId: start.requestId, credential: 'synthetic-google-id-token' }),
        f.service.complete({ requestId: start.requestId, credential: 'another-synthetic-google-id-token' }),
      ]);
      expect(complete.filter((value) => value.status === 'fulfilled').length).toBe(1);
      const before = await f.rows.findOneByOrFail({ id: start.requestId });
      expect(JSON.stringify(before)).not.toContain('synthetic-google-id-token');
      expect(before.identity?.externalIdentity).toBe('fixture-external');
      const exchanges = await Promise.allSettled([
        f.service.exchange({ requestId: start.requestId, codeVerifier: f.verifier }),
        f.service.exchange({ requestId: start.requestId, codeVerifier: f.verifier }),
      ]);
      expect(exchanges.filter((value) => value.status === 'fulfilled').length).toBe(1);
      expect(f.counts().issued).toBe(1);
      const consumed = await f.rows.findOneByOrFail({ id: start.requestId });
      expect(consumed.identity).toBeNull();
      expect(consumed.state).toBe('consumed');
      await expect(f.service.exchange({ requestId: start.requestId, codeVerifier: f.verifier })).rejects.toThrow();
    } finally {
      await f.db.destroy();
    }
  });

  it('rejects expired requests and cleans at most 100 expired records per pass', async () => {
    const f = await fixture();
    try {
      const start = await f.service.start({ codeChallenge: f.challenge });
      await f.rows.update(start.requestId, { expiresAt: new Date(Date.now() - 1) });
      await expect(f.service.available(start.requestId)).rejects.toThrow('expired');
      await expect(f.service.complete({ requestId: start.requestId, credential: 'synthetic' })).rejects.toThrow();
      expect(f.counts().verified).toBe(0);
      await f.rows.save(
        Array.from({ length: 100 }, () => ({
          id: randomBytes(32).toString('base64url'),
          codeChallenge: f.challenge,
          state: 'pending' as const,
          expiresAt: new Date(Date.now() - 100),
          identity: null,
          consumedAt: null,
        })),
      );
      await (f.service as any).cleanup();
      expect(await f.rows.count()).toBe(1);
    } finally {
      await f.db.destroy();
    }
  });

  it('serves a no-referrer, noncacheable CSP page without API or refresh tokens in its HTML or URLs', async () => {
    const f = await fixture();
    const original = process.env.GOOGLE_CLIENT_ID;
    process.env.GOOGLE_CLIENT_ID = 'fixture.apps.googleusercontent.com';
    try {
      const start = await f.service.start({ codeChallenge: f.challenge });
      const headers: Record<string, string> = {};
      let html = '';
      const reply = {
        header: (key: string, value: string) => {
          headers[key] = value;
          return reply;
        },
        type: () => reply,
        send: (body: string) => {
          html = body;
        },
      };
      await new DesktopSignInController(f.service).login(start.requestId, reply as any);
      expect(headers['referrer-policy']).toBe('no-referrer');
      expect(headers['cache-control']).toBe('no-store');
      expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(headers['content-security-policy']).not.toContain("'unsafe-inline'");
      expect(html).not.toContain('accessToken');
      expect(html).not.toContain('refreshToken');
      expect(html).toContain('/v1/auth/desktop/complete');
    } finally {
      if (original === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = original;
      await f.db.destroy();
    }
  });

  it('accepts hosted completion through real loopback Nest HTTP and rejects replay without exposing session tokens', async () => {
    const { Module } = await import('@nestjs/common');
    const { NestFactory } = await import('@nestjs/core');
    const { FastifyAdapter } = await import('@nestjs/platform-fastify');
    const f = await fixture();
    const original = process.env.GOOGLE_CLIENT_ID;
    process.env.GOOGLE_CLIENT_ID = 'fixture.apps.googleusercontent.com';
    class HttpFixture {}
    Module({
      controllers: [DesktopSignInController],
      providers: [{ provide: DesktopSignInService, useValue: f.service }],
    })(HttpFixture);
    const app = await NestFactory.create(HttpFixture, new FastifyAdapter(), { logger: false });
    try {
      await app.listen(0, '127.0.0.1');
      const origin = await app.getUrl();
      const start = await f.service.start({ codeChallenge: f.challenge });
      const page = await fetch(`${origin}/v1/auth/desktop/login/${start.requestId}`);
      expect(page.status).toBe(200);
      expect(page.headers.get('referrer-policy')).toBe('no-referrer');
      expect(page.headers.get('cache-control')).toBe('no-store');
      expect(await page.text()).not.toContain('synthetic-api');
      const complete = () =>
        fetch(`${origin}/v1/auth/desktop/complete`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ requestId: start.requestId, credential: 'synthetic-google' }),
        });
      const malformed = await fetch(`${origin}/v1/auth/desktop/complete`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requestId: start.requestId, credential: 'synthetic', unexpected: true }),
      });
      expect(malformed.status).toBe(400);
      const response = await complete();
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ success: true });
      expect((await complete()).status).toBe(401);
      expect((await f.service.exchange({ requestId: start.requestId, codeVerifier: f.verifier })).ready).toBe(true);
      expect(f.counts().issued).toBe(1);
    } finally {
      await app.close();
      await f.db.destroy();
      if (original === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = original;
    }
  });
});

describe('RefreshAuthSessionUseCase atomic consumption', () => {
  it('atomically consumes one refresh token across concurrent requests and rejects replay', async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [AuthSessionEntity, UserEntity],
      synchronize: true,
    }).initialize();
    try {
      const user = await db.getRepository(UserEntity).save({
        externalIdentity: 'fixture-subject',
        displayName: 'Fixture',
        email: 'fixture@example.invalid',
      });
      const repository = new TypeOrmAuthSessionRepository(db.getRepository(AuthSessionEntity));
      await repository.createSession({
        userId: user.id,
        tokenHash: hashAuthToken('synthetic-original-refresh'),
        expiresAt: new Date(Date.now() + 60000),
      });
      const useCase = new RefreshAuthSessionUseCase(createPinoLoggerMock() as any, repository, { signAccessToken: async () => 'synthetic-api' } as any);
      const results = await Promise.allSettled([useCase.execute('synthetic-original-refresh'), useCase.execute('synthetic-original-refresh')]);
      expect(results.filter((value) => value.status === 'fulfilled').length).toBe(1);
      expect(results.filter((value) => value.status === 'rejected').length).toBe(1);
      expect(await db.getRepository(AuthSessionEntity).count()).toBe(2);
      await expect(useCase.execute('synthetic-original-refresh')).rejects.toThrow('Invalid refresh');
      expect(await db.getRepository(AuthSessionEntity).count()).toBe(2);
    } finally {
      await db.destroy();
    }
  });
});
