import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { StepServiceContract } from './domain/contracts/step-service.contract';
import { StepEntity } from './domain/entities/step.entity';
import { StepRepository } from './domain/repositories/step.repository';
import { CreateStepUseCase } from './domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from './domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from './domain/use-cases/query-step-by-id.use-case';
import { QueryStepsUseCase } from './domain/use-cases/query-steps.use-case';
import { QueryStepsByAgencyUseCase } from './domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from './domain/use-cases/update-step.use-case';
import { QualityGateValidator } from './domain/validators/quality-gate.validator';
import { StepFormatter } from './inbound/formatters/step.formatter';
import { StepRouter } from './inbound/routers/step.router';

import { StepAdapter } from './outbound/adapters/step.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([StepEntity])],
  providers: [
    StepRouter,
    StepFormatter,
    StepRepository,
    QualityGateValidator,
    QueryStepsUseCase,
    QueryStepByIdUseCase,
    QueryStepsByAgencyUseCase,
    CreateStepUseCase,
    UpdateStepUseCase,
    DeleteStepUseCase,
    StepAdapter,
    {
      provide: StepServiceContract,
      useClass: StepAdapter,
    },
  ],
  exports: [
    StepServiceContract,
    QueryStepsUseCase,
    QueryStepByIdUseCase,
    QueryStepsByAgencyUseCase,
    CreateStepUseCase,
    UpdateStepUseCase,
    DeleteStepUseCase,
    StepRepository,
  ],
})
export class StepsModule {}
