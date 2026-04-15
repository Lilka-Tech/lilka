import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type LinkProfileInput,
  MutationLinkProfileInput,
} from '../../domain/dtos/user-profile.dto';
import { GetOrCreateUserProfileUseCase } from '../../domain/use-cases/get-or-create-user-profile.use-case';
import { LinkUserProfileUseCase } from '../../domain/use-cases/link-user-profile.use-case';
import { UnlinkUserProfileUseCase } from '../../domain/use-cases/unlink-user-profile.use-case';
import { UserProfileFormatter } from '../formatters/user-profile.formatter';
import { UserProfileResponseDto } from '../response-dtos/user-profile.response-dto';

@Router({ alias: 'userProfileRouter' })
export class UserProfileRouter {
  constructor(
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
    private readonly linkUserProfileUseCase: LinkUserProfileUseCase,
    private readonly unlinkUserProfileUseCase: UnlinkUserProfileUseCase,
    private readonly userProfileFormatter: UserProfileFormatter,
  ) {}

  @Query({ output: UserProfileResponseDto.QueryProfileResponse })
  async queryProfile() {
    const profile = await this.getOrCreateUserProfileUseCase.execute();
    return this.userProfileFormatter.toUserProfileResponse(profile);
  }

  @Mutation({
    input: MutationLinkProfileInput,
    output: UserProfileResponseDto.MutationLinkProfileResponse,
  })
  async linkProfile(@Input() data: LinkProfileInput) {
    const profile = await this.linkUserProfileUseCase.execute(data);
    return this.userProfileFormatter.toUserProfileResponse(profile);
  }

  @Mutation({ output: UserProfileResponseDto.MutationUnlinkProfileResponse })
  async unlinkProfile() {
    const profile = await this.unlinkUserProfileUseCase.execute();
    return this.userProfileFormatter.toUserProfileResponse(profile);
  }
}
