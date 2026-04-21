import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { type LinkProfileInput, MutationLinkProfileInput } from '../../domain/dtos/user-profile.dto';
import { GetOrCreateUserProfileUseCase } from '../../domain/use-cases/get-or-create-user-profile.use-case';
import { LinkUserProfileUseCase } from '../../domain/use-cases/link-user-profile.use-case';
import { QueryPlanQuotaUseCase } from '../../domain/use-cases/query-plan-quota.use-case';
import { UnlinkUserProfileUseCase } from '../../domain/use-cases/unlink-user-profile.use-case';
import { UserProfileFormatter } from '../formatters/user-profile.formatter';
import { UserProfileResponseDto } from '../response-dtos/user-profile.response-dto';

@Router({ alias: 'userProfileRouter' })
export class UserProfileRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
    private readonly linkUserProfileUseCase: LinkUserProfileUseCase,
    private readonly unlinkUserProfileUseCase: UnlinkUserProfileUseCase,
    private readonly queryPlanQuotaUseCase: QueryPlanQuotaUseCase,
    private readonly userProfileFormatter: UserProfileFormatter,
  ) {}

  @Query({ output: UserProfileResponseDto.QueryProfileResponse })
  async queryProfile() {
    this.logger.info(`input={}`);
    try {
      const profile = await this.getOrCreateUserProfileUseCase.execute();
      const result = this.userProfileFormatter.toUserProfileResponse(profile);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationLinkProfileInput,
    output: UserProfileResponseDto.MutationLinkProfileResponse,
  })
  async linkProfile(@Input() data: LinkProfileInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const profile = await this.linkUserProfileUseCase.execute(data);
      const result = this.userProfileFormatter.toUserProfileResponse(profile);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({ output: UserProfileResponseDto.QueryPlanQuotaResponse })
  async queryPlanQuota() {
    this.logger.info('input={}');
    try {
      const result = await this.queryPlanQuotaUseCase.execute();
      this.logger.info('completed');
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({ output: UserProfileResponseDto.MutationUnlinkProfileResponse })
  async unlinkProfile() {
    this.logger.info(`input={}`);
    try {
      const profile = await this.unlinkUserProfileUseCase.execute();
      const result = this.userProfileFormatter.toUserProfileResponse(profile);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
