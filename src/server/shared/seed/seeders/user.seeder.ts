import { Injectable, Logger } from '@nestjs/common';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { LinkUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/link-user-profile.use-case';
import { USER_FIXTURES } from '../fixtures/users.fixture';
import type { Seeder } from '../seed.types';

/**
 * Semente o perfil demo.
 *
 * Modelo atual: `UserProfile` é singleton (um único row via `findFirst`).
 * O seeder não cria "novos" usuários — ele pega o perfil único (criando
 * se necessário) e aplica os dados do Demo Seller via `LinkUserProfileUseCase`.
 *
 * Idempotência: se o perfil já estiver linkado com o email do fixture, skip.
 */
@Injectable()
export class UserSeeder implements Seeder {
  readonly name = 'UserSeeder';
  readonly scope = 'users' as const;
  private readonly logger = new Logger(UserSeeder.name);

  constructor(
    private readonly getOrCreate: GetOrCreateUserProfileUseCase,
    private readonly link: LinkUserProfileUseCase,
  ) {}

  async run(): Promise<void> {
    for (const fixture of USER_FIXTURES) {
      const profile = await this.getOrCreate.execute();

      if (profile.isLinked && profile.email === fixture.email) {
        this.logger.log(`skip: profile already linked as "${fixture.email}"`);
        continue;
      }

      await this.link.execute({
        auth0Id: fixture.auth0Id,
        email: fixture.email,
        name: fixture.name,
        avatarUrl: fixture.avatarUrl,
      });
      this.logger.log(`linked singleton profile as "${fixture.email}" (plan intent: ${fixture.plan})`);
    }
  }

  async clear(): Promise<void> {
    // Demo-ready seed: clear é best-effort. No-op — use ferramentas de DB.
    const names = USER_FIXTURES.map((f) => f.email).join(', ');
    this.logger.warn(`clear() no-op for UserSeeder (would affect: ${names}). Use DB tools.`);
  }
}
