import { z } from 'zod';

export const LinkProfileInputSchema = z.object({
  auth0Id: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  avatarUrl: z.string().url().nullable(),
});

export type LinkProfileInput = z.infer<typeof LinkProfileInputSchema>;

export const UserProfileOutputSchema = z.object({
  id: z.string(),
  auth0Id: z.string().nullable(),
  email: z.string().nullable(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  isLinked: z.boolean(),
});

export type UserProfileDto = z.infer<typeof UserProfileOutputSchema>;

export const QueryProfileOutput = UserProfileOutputSchema;
export const MutationLinkProfileInput = LinkProfileInputSchema;
export const MutationLinkProfileOutput = UserProfileOutputSchema;
export const MutationUnlinkProfileOutput = UserProfileOutputSchema;
