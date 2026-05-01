import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { TaskUsageQueryContract } from './domain/contracts/task-usage-query.contract';
import { UserProfileServiceContract } from './domain/contracts/user-profile-service.contract';
import { UserProfileEntity } from './domain/entities/user-profile.entity';
import { UserProfileRepository } from './domain/repositories/user-profile.repository';
import { UserProfileService } from './domain/services/user-profile.service';
import { GetOrCreateUserProfileUseCase } from './domain/use-cases/get-or-create-user-profile.use-case';
import { LinkUserProfileUseCase } from './domain/use-cases/link-user-profile.use-case';
import { QueryPlanQuotaUseCase } from './domain/use-cases/query-plan-quota.use-case';
import { UnlinkUserProfileUseCase } from './domain/use-cases/unlink-user-profile.use-case';
import { UserProfileFormatter } from './inbound/formatters/user-profile.formatter';
import { UserProfileRouter } from './inbound/routers/user-profile.router';
import { TaskUsageQueryAdapter } from './outbound/adapters/task-usage-query.adapter';
import { UserProfileAdapter } from './outbound/adapters/user-profile.adapter';
import { UserProfileScopeBackfillService } from './outbound/services/user-profile-scope-backfill.service';

@Module({
  imports: [TypeOrmModule.forFeature([UserProfileEntity]), TasksModule],
  providers: [
    UserProfileRepository,
    UserProfileRouter,
    GetOrCreateUserProfileUseCase,
    LinkUserProfileUseCase,
    UnlinkUserProfileUseCase,
    QueryPlanQuotaUseCase,
    UserProfileService,
    UserProfileScopeBackfillService,
    UserProfileAdapter,
    UserProfileFormatter,
    TaskUsageQueryAdapter,
    {
      provide: UserProfileServiceContract,
      useClass: UserProfileAdapter,
    },
    {
      provide: TaskUsageQueryContract,
      useClass: TaskUsageQueryAdapter,
    },
  ],
  exports: [UserProfileRepository, UserProfileService, UserProfileServiceContract, GetOrCreateUserProfileUseCase, LinkUserProfileUseCase],
})
export class UserProfileModule {}
