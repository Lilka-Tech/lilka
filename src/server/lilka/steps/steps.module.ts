import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AgencyCoreModule } from '../agencies/agencies-core.module';
import { AgentsModule } from '../agents/agents.module';
import { StepEntity } from './domain/entities/step.entity';
import { StepRepository } from './domain/repositories/step.repository';
import { ApplyModelConfigToAgencyAgentsUseCase } from './domain/use-cases/apply-model-config-to-agency-agents.use-case';
import { CreateStepUseCase } from './domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from './domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from './domain/use-cases/query-step-by-id.use-case';
import { QueryStepsUseCase } from './domain/use-cases/query-steps.use-case';
import { QueryStepsByAgencyUseCase } from './domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from './domain/use-cases/update-step.use-case';
import { AgencyFinalStepService } from './domain/services/agency-final-step.service';
import { StepReferenceValidator } from './domain/validators/step-reference.validator';
import { StepRouter } from './inbound/routers/step.router';

import { StepRepositoryAdapter } from './outbound/adapters/step.repository.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([StepEntity]), AgencyCoreModule, AgentsModule],
  providers: [
    StepRouter,
    { provide: StepRepository, useClass: StepRepositoryAdapter },
    AgencyFinalStepService,
    StepReferenceValidator,
    QueryStepsUseCase,
    QueryStepByIdUseCase,
    QueryStepsByAgencyUseCase,
    CreateStepUseCase,
    UpdateStepUseCase,
    DeleteStepUseCase,
    ApplyModelConfigToAgencyAgentsUseCase,
  ],
  exports: [
    QueryStepByIdUseCase,
    QueryStepsByAgencyUseCase,
    CreateStepUseCase,
    UpdateStepUseCase,
    DeleteStepUseCase,
    StepRepository,
    ApplyModelConfigToAgencyAgentsUseCase,
    AgencyFinalStepService,
  ],
})
export class StepsModule {}
