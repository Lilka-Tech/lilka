import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CloudArtifactEntity, CloudDeploymentEntity, CloudDeploymentRevisionEntity, CloudRunEntity } from '../cloud/domain/entities/cloud-execution.entity';
import { TenancyModule } from '../tenancy/tenancy.module';
import { CloudTaskCommentEntity, CloudTaskEntity } from './domain/entities/cloud-task.entity';
import { CloudRevisionTargetService } from './domain/services/cloud-revision-target.service';
import { CloudTaskService } from './domain/services/cloud-task.service';
import { CloudTaskLiveEventService } from './domain/services/cloud-task-live-event.service';
import { CloudTaskProjectionService } from './domain/services/cloud-task-projection.service';
import { CloudTaskRunSyncService } from './domain/services/cloud-task-run-sync.service';
import { CloudTaskRouter } from './inbound/routers/cloud-task.router';
import { CloudRunBullmqProducer } from './outbound/cloud-run-bullmq.producer';

@Module({
  imports: [
    TenancyModule,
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
    CloudTaskService,
    CloudTaskProjectionService,
    CloudTaskLiveEventService,
    CloudTaskRunSyncService,
    CloudRevisionTargetService,
    CloudRunBullmqProducer,
  ],
  exports: [CloudTaskService, CloudTaskProjectionService, CloudRevisionTargetService, CloudRunBullmqProducer],
})
export class CloudTasksModule {}
