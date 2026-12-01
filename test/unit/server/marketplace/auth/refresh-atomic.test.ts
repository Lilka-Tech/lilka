import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AuthSessionEntity } from '@/server/api/auth/domain/entities/auth-session.entity';
import { hashAuthToken } from '@/server/api/auth/domain/services/auth-token.helpers';
import { RefreshAuthSessionUseCase } from '@/server/api/auth/domain/use-cases/refresh-auth-session.use-case';
import { TypeOrmAuthSessionRepository } from '@/server/api/auth/outbound/adapters/typeorm-auth-session.repository';
import { UserEntity } from '@/server/api/users/domain/entities/user.entity';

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
    const useCase = new RefreshAuthSessionUseCase({ info: () => {} } as any, repository, { signAccessToken: async () => 'synthetic-api' } as any);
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
