import { z } from 'zod';

export class UserProfileResponseDto {
  static UserProfileResponse = z.object({
    id: z.string(),
    auth0Id: z.string().nullable(),
    email: z.string().nullable(),
    name: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    isLinked: z.boolean(),
  });

  static QueryProfileResponse = UserProfileResponseDto.UserProfileResponse;
  static MutationLinkProfileResponse = UserProfileResponseDto.UserProfileResponse;
  static MutationUnlinkProfileResponse = UserProfileResponseDto.UserProfileResponse;
}
