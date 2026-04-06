import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserProfileEntity } from '../entities/user-profile.entity';
import type { LinkProfileInput } from '../../inbound/dtos/user-profile.dtos';

@Injectable()
export class UserProfileService {
  constructor(
    @InjectRepository(UserProfileEntity)
    private readonly repository: Repository<UserProfileEntity>,
  ) {}

  async getOrCreateProfile(): Promise<UserProfileEntity> {
    let profile = await this.repository.findOne({ where: {} });
    if (!profile) {
      profile = this.repository.create({
        auth0Id: null,
        email: null,
        name: null,
        avatarUrl: null,
        isLinked: false,
      });
      profile = await this.repository.save(profile);
    }
    return profile;
  }

  async linkProfile(data: LinkProfileInput): Promise<UserProfileEntity> {
    const profile = await this.getOrCreateProfile();
    profile.auth0Id = data.auth0Id;
    profile.email = data.email;
    profile.name = data.name;
    profile.avatarUrl = data.avatarUrl;
    profile.isLinked = true;
    return this.repository.save(profile);
  }

  async unlinkProfile(): Promise<UserProfileEntity> {
    const profile = await this.getOrCreateProfile();
    profile.auth0Id = null;
    profile.email = null;
    profile.name = null;
    profile.avatarUrl = null;
    profile.isLinked = false;
    return this.repository.save(profile);
  }
}
