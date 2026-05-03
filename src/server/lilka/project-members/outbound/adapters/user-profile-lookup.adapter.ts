import { Injectable } from '@nestjs/common';
import { UserProfileRepository } from '@/server/lilka/user-profile/domain/repositories/user-profile.repository';
import { UserProfileLookupContract } from '../../domain/contracts/user-profile-lookup.contract';

@Injectable()
export class UserProfileLookupAdapter implements UserProfileLookupContract {
  constructor(private readonly userProfileRepository: UserProfileRepository) {}

  async findUserById(id: string): Promise<{ id: string; name?: string | null } | null> {
    const profile = await this.userProfileRepository.findById(id);
    if (!profile) {
      return null;
    }
    return { id: profile.id, name: profile.name };
  }
}
