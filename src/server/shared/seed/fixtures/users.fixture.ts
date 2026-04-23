import type { LinkProfileInput } from '@/server/lilka/user-profile/domain/types/link-profile-input.type';

/**
 * Fixture para o Demo Seller — usado pelo `UserSeeder` para transformar o
 * perfil singleton (`GetOrCreateUserProfileUseCase`) em um perfil "linkado"
 * com dados estáveis de demonstração.
 *
 * Observação: o modelo de `UserProfile` hoje é single-user (um único row
 * via `findFirst`). Não há criação multi-user por email — o seeder faz
 * `get-or-create` + `link`.
 */
export interface UserFixture extends LinkProfileInput {
  /**
   * Plan desejado para o perfil. Não é aplicado pelo `LinkUserProfileUseCase`
   * (que não toca em `plan`), mas fica registrado aqui como metadado da
   * intenção do seed para referência/futura expansão.
   */
  plan: 'free' | 'pro' | 'team';
}

export const DEMO_SELLER: UserFixture = {
  auth0Id: 'seed|demo-seller',
  email: 'demo-seller@lilka.local',
  name: 'Lilka Demo Seller',
  avatarUrl: null,
  plan: 'pro',
};

export const USER_FIXTURES: UserFixture[] = [DEMO_SELLER];
