import { Injectable } from '@nestjs/common';
import type { MarketplaceUserEntity } from '../../domain/entities/marketplace-user.entity';

@Injectable()
export class MarketplaceUserFormatter {
  toDto(entity: MarketplaceUserEntity) {
    return {
      id: entity.id,
      displayName: entity.displayName,
      email: entity.email,
      avatarUrl: entity.avatarUrl ?? null,
      bio: entity.bio ?? null,
    };
  }

  toDtoList(entities: MarketplaceUserEntity[]) {
    return entities.map((entity) => this.toDto(entity));
  }

  toSellerDto(entity: MarketplaceUserEntity & { listingsCount: number }) {
    return {
      ...this.toDto(entity),
      listingsCount: entity.listingsCount,
    };
  }
}
