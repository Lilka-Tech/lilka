import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionModule } from '../execution/execution.module';
import { MessagesModule } from '../messages/messages.module';
import { StepEntity } from './domain/entities/step.entity';
import { StepRepository } from './domain/repositories/step.repository';
import { StepService } from './domain/services/step.service';
import { StepExecutionService } from './domain/services/step-execution.service';
import { StepExecutionLifecycleService } from './domain/services/step-execution-lifecycle.service';
import { StepWorkspaceRegistrar } from './domain/adapters/workspace-data.registrar';
import { StepRouter } from './inbound/routers/step.router';

@Module({
  imports: [TypeOrmModule.forFeature([StepEntity]), MessagesModule, ExecutionModule],
  providers: [StepRouter, StepRepository, StepExecutionLifecycleService, StepExecutionService, StepService, StepWorkspaceRegistrar],
  exports: [StepService],
})
export class StepsModule {}
