import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionModule } from '../execution/execution.module';
import { MessagesModule } from '../messages/messages.module';
import { StepEntity } from './domain/entities/step.entity';
import { StepRepository } from './domain/repositories/step.repository';
import { StepService } from './domain/services/step.service';
import { StepExecutionService } from './domain/services/step-execution.service';
import { StepRouter } from './inbound/routers/step.router';

@Module({
  imports: [TypeOrmModule.forFeature([StepEntity]), MessagesModule, ExecutionModule],
  providers: [StepRouter, StepRepository, StepExecutionService, StepService],
  exports: [StepService],
})
export class StepsModule {}
