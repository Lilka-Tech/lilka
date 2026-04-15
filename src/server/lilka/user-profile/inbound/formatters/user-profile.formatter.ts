import { Injectable } from '@nestjs/common';
import type { UserProfileEntity } from '../../domain/entities/user-profile.entity';

@Injectable()
export class UserProfileFormatter {
  toUserProfileResponse(entity: UserProfileEntity) {
    return {
      id: entity.id,
      auth0Id: entity.auth0Id,
      email: entity.email,
      name: entity.name,
      avatarUrl: entity.avatarUrl,
      isLinked: entity.isLinked,
    };
  }

  toUserProfileListResponse(entities: UserProfileEntity[]) {
    return entities.map((entity) => this.toUserProfileResponse(entity));
  }
}
