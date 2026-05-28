import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { StepEntity } from './domain/entities/step.entity';
import { StepRepository } from './domain/repositories/step.repository';
import { CreateStepUseCase } from './domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from './domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from './domain/use-cases/query-step-by-id.use-case';
import { QueryStepsUseCase } from './domain/use-cases/query-steps.use-case';
import { QueryStepsByAgencyUseCase } from './domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from './domain/use-cases/update-step.use-case';
import { QualityGateValidator } from './domain/validators/quality-gate.validator';
import { StepRouter } from './inbound/routers/step.router';

@Module({
  imports: [TypeOrmModule.forFeature([StepEntity])],
  providers: [
    StepRouter,
    StepRepository,
    QualityGateValidator,
    QueryStepsUseCase,
    QueryStepByIdUseCase,
    QueryStepsByAgencyUseCase,
    CreateStepUseCase,
    UpdateStepUseCase,
    DeleteStepUseCase,
  ],
  exports: [QueryStepsUseCase, QueryStepByIdUseCase, QueryStepsByAgencyUseCase, CreateStepUseCase, UpdateStepUseCase, DeleteStepUseCase, StepRepository],
})
export class StepsModule {}
