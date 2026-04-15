import { z } from 'zod';
import type { LinkProfileInput as DomainLinkProfileInput } from '../../domain/types/link-profile-input.type';

export class UserProfileDtoHelper {
  static LinkProfileInputSchema = z.object({
    auth0Id: z.string().min(1),
    email: z.string().email(),
    name: z.string().min(1),
    avatarUrl: z.string().url().nullable(),
  });

  static MutationLinkProfileInput = UserProfileDtoHelper.LinkProfileInputSchema;
}

export const LinkProfileInputSchema = UserProfileDtoHelper.LinkProfileInputSchema;
export const MutationLinkProfileInput = UserProfileDtoHelper.MutationLinkProfileInput;

export type LinkProfileInput = z.infer<typeof UserProfileDtoHelper.LinkProfileInputSchema> &
  DomainLinkProfileInput;

// Backward-compat re-exports — canonical definitions now in inbound/response-dtos/
import { UserProfileResponseDto } from '../../inbound/response-dtos/user-profile.response-dto';
export const UserProfileOutputSchema = UserProfileResponseDto.UserProfileResponse;
export const QueryProfileOutput = UserProfileResponseDto.QueryProfileResponse;
export const MutationLinkProfileOutput = UserProfileResponseDto.MutationLinkProfileResponse;
export const MutationUnlinkProfileOutput = UserProfileResponseDto.MutationUnlinkProfileResponse;
export type UserProfileDto = z.infer<typeof UserProfileResponseDto.UserProfileResponse>;
