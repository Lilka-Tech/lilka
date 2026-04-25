import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { MarketplaceUserCreatePayload } from '../dtos/marketplace-user.dto';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';

@Injectable()
export class MarketplaceUserRepository {
  constructor(
    @InjectRepository(MarketplaceUserEntity)
    private readonly userRepo: Repository<MarketplaceUserEntity>,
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
}
