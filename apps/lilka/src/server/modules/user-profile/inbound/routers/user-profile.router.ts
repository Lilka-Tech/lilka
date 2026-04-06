import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type LinkProfileInput,
  MutationLinkProfileInput,
  MutationLinkProfileOutput,
  MutationUnlinkProfileOutput,
  QueryProfileOutput,
} from '../dtos/user-profile.dtos';
import { UserProfileService } from '../../domain/services/user-profile.service';

@Router()
export class UserProfileRouter {
  constructor(private readonly userProfileService: UserProfileService) {}

  @Query({ output: QueryProfileOutput })
  queryProfile() {
    return this.userProfileService.getOrCreateProfile();
  }

  @Mutation({ input: MutationLinkProfileInput, output: MutationLinkProfileOutput })
  linkProfile(@Input() data: LinkProfileInput) {
    return this.userProfileService.linkProfile(data);
  }

  @Mutation({ output: MutationUnlinkProfileOutput })
  unlinkProfile() {
    return this.userProfileService.unlinkProfile();
  }
}
