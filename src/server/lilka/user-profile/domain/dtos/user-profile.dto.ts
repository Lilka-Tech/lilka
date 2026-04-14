import { z } from 'zod';
import type { LinkProfileInput as DomainLinkProfileInput } from '../../domain/types/link-profile-input.type';

export class UserProfileDtoHelper {
  static LinkProfileInputSchema = z.object({
    auth0Id: z.string().min(1),
    email: z.string().email(),
    name: z.string().min(1),
    avatarUrl: z.string().url().nullable(),
  });

  static UserProfileOutputSchema = z.object({
    id: z.string(),
    auth0Id: z.string().nullable(),
    email: z.string().nullable(),
    name: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    isLinked: z.boolean(),
  });

  static QueryProfileOutput = UserProfileDtoHelper.UserProfileOutputSchema;
  static MutationLinkProfileInput = UserProfileDtoHelper.LinkProfileInputSchema;
  static MutationLinkProfileOutput = UserProfileDtoHelper.UserProfileOutputSchema;
  static MutationUnlinkProfileOutput = UserProfileDtoHelper.UserProfileOutputSchema;
}

export const LinkProfileInputSchema = UserProfileDtoHelper.LinkProfileInputSchema;
export const UserProfileOutputSchema = UserProfileDtoHelper.UserProfileOutputSchema;

export const QueryProfileOutput = UserProfileDtoHelper.QueryProfileOutput;
export const MutationLinkProfileInput = UserProfileDtoHelper.MutationLinkProfileInput;
export const MutationLinkProfileOutput = UserProfileDtoHelper.MutationLinkProfileOutput;
export const MutationUnlinkProfileOutput = UserProfileDtoHelper.MutationUnlinkProfileOutput;

export type LinkProfileInput = z.infer<typeof UserProfileDtoHelper.LinkProfileInputSchema> &
  DomainLinkProfileInput;
export type UserProfileDto = z.infer<typeof UserProfileDtoHelper.UserProfileOutputSchema>;


// tRPC re-exports: expose Helper members as top-level consts
