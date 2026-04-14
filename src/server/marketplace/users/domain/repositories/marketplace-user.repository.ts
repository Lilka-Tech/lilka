import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ListingEntity } from '@server/marketplace/listings/domain/entities/listing.entity';
import { Repository } from 'typeorm';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';

export interface MarketplaceUserCreatePayload {
  auth0Id: string;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  bio: string | null;
}

@Injectable()
export class MarketplaceUserRepository {
  constructor(
    @InjectRepository(MarketplaceUserEntity)
    private readonly userRepo: Repository<MarketplaceUserEntity>,
    @InjectRepository(ListingEntity)
    private readonly listingRepo: Repository<ListingEntity>,
  ) {}

  async findByAuth0Id(auth0Id: string): Promise<MarketplaceUserEntity | null> {
    return this.userRepo.findOne({ where: { auth0Id } });
  }

  async findById(id: string): Promise<MarketplaceUserEntity | null> {
    return this.userRepo.findOne({ where: { id } });
  }

  createDraft(data: MarketplaceUserCreatePayload): MarketplaceUserEntity {
    return this.userRepo.create(data);
  }

  async save(user: MarketplaceUserEntity): Promise<MarketplaceUserEntity> {
    return this.userRepo.save(user);
  }

  async countPublishedListingsBySeller(sellerId: string): Promise<number> {
    return this.listingRepo.count({
      where: { sellerId, status: 'published' },
    });
  }
}
