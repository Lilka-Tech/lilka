import type { UserEntity } from '../../domain/entities/user.entity';

type SellerProfile = UserEntity & { listingsCount: number };

export function toUserOutput(user: UserEntity) {
  return {
    id: user.id,
    displayName: user.displayName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
  };
}

export function toSellerProfileOutput(seller: SellerProfile) {
  return {
    id: seller.id,
    displayName: seller.displayName,
    avatarUrl: seller.avatarUrl,
    bio: seller.bio,
    listingsCount: seller.listingsCount,
  };
}

export function toUserPreferencesOutput(user: UserEntity) {
  return {
    defaultTemperature: user.defaultTemperature,
    defaultMaxTokens: user.defaultMaxTokens,
    defaultTopP: user.defaultTopP,
    defaultPresencePenalty: user.defaultPresencePenalty,
    defaultFrequencyPenalty: user.defaultFrequencyPenalty,
    defaultTimeout: user.defaultTimeout,
    preferences: user.preferences,
  };
}
