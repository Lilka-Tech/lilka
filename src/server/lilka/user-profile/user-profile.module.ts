import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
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
import { UserProfileAdapter } from './outbound/adapters/user-profile.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([UserProfileEntity, TaskEntity])],
  providers: [
    UserProfileRepository,
    UserProfileRouter,
    GetOrCreateUserProfileUseCase,
    LinkUserProfileUseCase,
    UnlinkUserProfileUseCase,
    QueryPlanQuotaUseCase,
    UserProfileService,
    UserProfileAdapter,
    UserProfileFormatter,
    {
      provide: UserProfileServiceContract,
      useClass: UserProfileAdapter,
    },
  ],
  exports: [UserProfileService, UserProfileServiceContract, GetOrCreateUserProfileUseCase],
})
export class UserProfileModule {}
