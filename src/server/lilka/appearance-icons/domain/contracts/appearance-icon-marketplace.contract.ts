import type { UUID } from 'node:crypto';
import type { AppearanceIconEntity } from '../entities/appearance-icon.entity';

export abstract class AppearanceIconMarketplaceContract {
  abstract download(marketplaceId: UUID): Promise<AppearanceIconEntity>;
  abstract publish(icon: AppearanceIconEntity): Promise<AppearanceIconEntity>;
}
