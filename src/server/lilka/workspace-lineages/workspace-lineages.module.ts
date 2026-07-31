import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { TaskRevisionEntity } from './domain/entities/task-revision.entity';
import { WorkspaceLineageEntity } from './domain/entities/workspace-lineage.entity';
import { TaskRevisionRepository } from './domain/repositories/task-revision.repository';
import { WorkspaceLineageRepository } from './domain/repositories/workspace-lineage.repository';
import { WorkspaceGitService } from './domain/services/workspace-git.service';
import { WorkspaceLineageService } from './domain/services/workspace-lineage.service';
import { WorkspaceLineageRouter } from './inbound/routers/workspace-lineage.router';

@Module({
  imports: [TypeOrmModule.forFeature([TaskEntity, WorkspaceLineageEntity, TaskRevisionEntity]), ToolsModule, ExecutionTracesModule],
  providers: [WorkspaceLineageRouter, WorkspaceLineageRepository, TaskRevisionRepository, WorkspaceGitService, WorkspaceLineageService],
  exports: [WorkspaceLineageService],
})
export class WorkspaceLineagesModule {}
