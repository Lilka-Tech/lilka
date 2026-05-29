import type { UUID } from '@/server/shared/types/uuid';
import type { AppearanceThemeEntity } from '../entities/appearance-theme.entity';

export abstract class AppearanceThemeMarketplaceContract {
  abstract download(marketplaceId: UUID): Promise<AppearanceThemeEntity>;
  abstract publish(theme: AppearanceThemeEntity): Promise<AppearanceThemeEntity>;
}
