import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunArtifactEntity,
  CloudRunAttemptEntity,
  CloudRunEntity,
  CloudRunEventEntity,
  CloudRunOutboxEntity,
} from '@/server/api/cloud/domain/entities/cloud-execution.entity';
import { FailClosedRunnerExecution, RunnerExecutionPort, TrustedSmokeRunnerExecution } from './domain/runner-execution.port';
import { RunnerJobRepository } from './domain/runner-job.repository';
import { RunnerLoopService } from './domain/runner-loop.service';
import { RunnerHealthController } from './inbound/runner-health.controller';
import { TypeOrmRunnerJobRepository } from './outbound/typeorm-runner-job.repository';
import { createRunnerDatabaseOptions } from './runner-database.config';

const RUNNER_ENTITIES = [
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunEntity,
  CloudRunAttemptEntity,
  CloudRunOutboxEntity,
  CloudRunEventEntity,
  CloudRunArtifactEntity,
];

@Module({
  imports: [TypeOrmModule.forRoot(createRunnerDatabaseOptions()), TypeOrmModule.forFeature(RUNNER_ENTITIES)],
  controllers: [RunnerHealthController],
  providers: [
    RunnerLoopService,
    { provide: RunnerJobRepository, useClass: TypeOrmRunnerJobRepository },
    {
      provide: RunnerExecutionPort,
      useFactory: () => (process.env.RUNNER_EXECUTION_MODE === 'trusted-smoke' ? new TrustedSmokeRunnerExecution() : new FailClosedRunnerExecution()),
    },
  ],
})
export class RunnerModule {}
