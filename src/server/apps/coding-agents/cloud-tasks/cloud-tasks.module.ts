import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectsModule } from '@/server/api/projects/projects.module';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { UserAccountsModule } from '@/server/api/users/user-accounts.module';
import { CloudArtifactEntity, CloudDeploymentEntity, CloudDeploymentRevisionEntity, CloudRunEntity } from '../cloud/domain/entities/cloud-execution.entity';
import { CloudProjectMembershipContract } from './domain/contracts/cloud-project-membership.contract';
import { CloudTaskCommentEntity, CloudTaskEntity } from './domain/entities/cloud-task.entity';
import { CloudProjectAuthService } from './domain/services/cloud-project-auth.service';
import { CloudRevisionTargetService } from './domain/services/cloud-revision-target.service';
import { CloudTaskService } from './domain/services/cloud-task.service';
import { CloudTaskLiveEventService } from './domain/services/cloud-task-live-event.service';
import { CloudTaskProjectionService } from './domain/services/cloud-task-projection.service';
import { CloudTaskRunSyncService } from './domain/services/cloud-task-run-sync.service';
import { CloudTaskRouter } from './inbound/routers/cloud-task.router';
import { CloudRunBullmqProducer } from './outbound/cloud-run-bullmq.producer';
import { TypeOrmCloudProjectMembershipAdapter } from './outbound/typeorm-cloud-project-membership.adapter';

@Module({
  imports: [
    TenancyModule,
    UserAccountsModule,
    ProjectsModule,
    TypeOrmModule.forFeature([
      CloudTaskEntity,
      CloudTaskCommentEntity,
      CloudRunEntity,
      CloudDeploymentEntity,
      CloudDeploymentRevisionEntity,
      CloudArtifactEntity,
    ]),
  ],
  providers: [
    CloudTaskRouter,
    { provide: CloudProjectMembershipContract, useClass: TypeOrmCloudProjectMembershipAdapter },
    CloudProjectAuthService,
    CloudTaskService,
    CloudTaskProjectionService,
    CloudTaskLiveEventService,
    CloudTaskRunSyncService,
    CloudRevisionTargetService,
    CloudRunBullmqProducer,
  ],
  exports: [
    CloudProjectAuthService,
    CloudProjectMembershipContract,
    CloudTaskService,
    CloudTaskProjectionService,
    CloudRevisionTargetService,
    CloudRunBullmqProducer,
  ],
})
export class CloudTasksModule {}
