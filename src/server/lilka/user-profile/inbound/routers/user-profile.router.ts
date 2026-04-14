import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type LinkProfileInput,
  MutationLinkProfileInput,
  MutationLinkProfileOutput,
  MutationUnlinkProfileOutput,
  QueryProfileOutput,
} from '../../domain/dtos/user-profile.dto';
import { UserProfileService } from '../../domain/services/user-profile.service';
import { UserProfileFormatter } from '../formatters/user-profile.formatter';

@Router({ alias: 'userProfileRouter' })
export class UserProfileRouter {
  constructor(
    @Inject(UserProfileService) private readonly userProfileService: UserProfileService,
    private readonly userProfileFormatter: UserProfileFormatter,
  ) {}

  @Query({ output: QueryProfileOutput })
  async queryProfile() {
    const profile = await this.userProfileService.getOrCreateProfile();
    return this.userProfileFormatter.toDto(profile);
  }

  @Mutation({ input: MutationLinkProfileInput, output: MutationLinkProfileOutput })
  async linkProfile(@Input() data: LinkProfileInput) {
    const profile = await this.userProfileService.linkProfile(data);
    return this.userProfileFormatter.toDto(profile);
  }

  @Mutation({ output: MutationUnlinkProfileOutput })
  async unlinkProfile() {
    const profile = await this.userProfileService.unlinkProfile();
    return this.userProfileFormatter.toDto(profile);
  }
}
