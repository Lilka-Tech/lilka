import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { GetOrCreateUserProfileUseCase } from '../../domain/use-cases/get-or-create-user-profile.use-case';
import { LinkUserProfileUseCase } from '../../domain/use-cases/link-user-profile.use-case';
import { QueryPlanQuotaUseCase } from '../../domain/use-cases/query-plan-quota.use-case';
import { UnlinkUserProfileUseCase } from '../../domain/use-cases/unlink-user-profile.use-case';
import {
  type LinkProfileInput,
  MutationLinkProfileInput,
  PlanQuotaResponseSchema,
  toUserProfileResponse,
  UserProfileResponseSchema,
} from '../dtos/user-profile.dto';

@Router({ alias: 'userProfileRouter' })
export class UserProfileRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
    private readonly linkUserProfileUseCase: LinkUserProfileUseCase,
    private readonly unlinkUserProfileUseCase: UnlinkUserProfileUseCase,
    private readonly queryPlanQuotaUseCase: QueryPlanQuotaUseCase,
  ) {}

  @Query({ output: UserProfileResponseSchema })
  async queryProfile() {
    this.logger.info(`input={}`);
    try {
      const profile = await this.getOrCreateUserProfileUseCase.execute();
      const result = toUserProfileResponse(profile);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationLinkProfileInput,
    output: UserProfileResponseSchema,
  })
  async linkProfile(@Input() data: LinkProfileInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const profile = await this.linkUserProfileUseCase.execute(data);
      const result = toUserProfileResponse(profile);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({ output: PlanQuotaResponseSchema })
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

  @Mutation({ output: UserProfileResponseSchema })
  async unlinkProfile() {
    this.logger.info(`input={}`);
    try {
      const profile = await this.unlinkUserProfileUseCase.execute();
      const result = toUserProfileResponse(profile);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
