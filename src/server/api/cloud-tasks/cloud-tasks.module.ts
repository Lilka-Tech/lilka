import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CloudArtifactEntity, CloudDeploymentEntity, CloudDeploymentRevisionEntity, CloudRunEntity } from '../cloud/domain/entities/cloud-execution.entity';
import { ProjectsModule } from '../projects/projects.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { UserAccountsModule } from '../users/user-accounts.module';
import { CloudTaskCommentEntity, CloudTaskEntity } from './domain/entities/cloud-task.entity';
import { CloudRevisionTargetService } from './domain/services/cloud-revision-target.service';
import { CloudProjectAuthService } from './domain/services/cloud-project-auth.service';
import { CloudTaskService } from './domain/services/cloud-task.service';
import { CloudTaskLiveEventService } from './domain/services/cloud-task-live-event.service';
import { CloudTaskProjectionService } from './domain/services/cloud-task-projection.service';
import { CloudTaskRunSyncService } from './domain/services/cloud-task-run-sync.service';
import { CloudTaskRouter } from './inbound/routers/cloud-task.router';
import { CloudRunBullmqProducer } from './outbound/cloud-run-bullmq.producer';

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
    CloudProjectAuthService,
    CloudTaskService,
    CloudTaskProjectionService,
    CloudTaskLiveEventService,
    CloudTaskRunSyncService,
    CloudRevisionTargetService,
    CloudRunBullmqProducer,
  ],
  exports: [CloudProjectAuthService, CloudTaskService, CloudTaskProjectionService, CloudRevisionTargetService, CloudRunBullmqProducer],
})
export class CloudTasksModule {}
