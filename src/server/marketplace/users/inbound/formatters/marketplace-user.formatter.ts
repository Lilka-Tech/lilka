import { Injectable } from '@nestjs/common';
import type { MarketplaceUserEntity } from '../../domain/entities/marketplace-user.entity';

@Injectable()
export class MarketplaceUserFormatter {
  toMarketplaceUserResponse(entity: MarketplaceUserEntity) {
    return {
      id: entity.id,
      displayName: entity.displayName,
      email: entity.email,
      avatarUrl: entity.avatarUrl ?? null,
      bio: entity.bio ?? null,
    };
  }

  toMarketplaceUserListResponse(entities: MarketplaceUserEntity[]) {
    return entities.map((entity) => this.toMarketplaceUserResponse(entity));
  }

  toSellerProfileResponse(entity: MarketplaceUserEntity & { listingsCount: number }) {
    return {
      ...this.toMarketplaceUserResponse(entity),
      listingsCount: entity.listingsCount,
    };
  }
}
