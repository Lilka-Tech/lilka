import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserProfileEntity } from '../entities/user-profile.entity';

@Injectable()
export class UserProfileRepository {
  constructor(
    @InjectRepository(UserProfileEntity)
    private readonly repo: Repository<UserProfileEntity>,
  ) {}

  async findFirst(): Promise<UserProfileEntity | null> {
    return this.repo.findOne({ where: {} });
  }

  async findByStripeCustomerId(stripeCustomerId: string): Promise<UserProfileEntity | null> {
    return this.repo.findOne({ where: { stripeCustomerId } });
  }

  async findByStripeSubscriptionId(stripeSubscriptionId: string): Promise<UserProfileEntity | null> {
    return this.repo.findOne({ where: { stripeSubscriptionId } });
  }

  async findById(id: string): Promise<UserProfileEntity | null> {
    return this.repo.findOne({ where: { id } });
  }

  createDraft(data: Partial<UserProfileEntity>): UserProfileEntity {
    return this.repo.create(data);
  }

  async save(profile: UserProfileEntity): Promise<UserProfileEntity> {
    return this.repo.save(profile);
  }
}
