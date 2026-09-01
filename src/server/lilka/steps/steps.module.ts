import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AgencyCoreModule } from '../agencies/agencies-core.module';
import { AgentsModule } from '../agents/agents.module';
import { StepEntity } from './domain/entities/step.entity';
import { StepRepository } from './domain/repositories/step.repository';
import { AgencyFinalStepService } from './domain/services/agency-final-step.service';
import { AgencyGraphTopologyService } from './domain/services/agency-graph-topology.service';
import { ParallelStepTopologyService } from './domain/services/parallel-step-topology.service';
import { ApplyModelConfigToAgencyAgentsUseCase } from './domain/use-cases/apply-model-config-to-agency-agents.use-case';
import { CreateStepUseCase } from './domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from './domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from './domain/use-cases/query-step-by-id.use-case';
import { QueryStepsUseCase } from './domain/use-cases/query-steps.use-case';
import { QueryStepsByAgencyUseCase } from './domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from './domain/use-cases/update-step.use-case';
import { StepReferenceValidator } from './domain/validators/step-reference.validator';
import { StepRouter } from './inbound/routers/step.router';

import { StepRepositoryAdapter } from './outbound/adapters/step.repository.adapter';
import { AgencyGraphMigrationSeed } from './outbound/seed/agency-graph-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([StepEntity]), forwardRef(() => AgencyCoreModule), forwardRef(() => AgentsModule)],
  providers: [
    StepRouter,
    { provide: StepRepository, useClass: StepRepositoryAdapter },
    AgencyFinalStepService,
    AgencyGraphTopologyService,
    ParallelStepTopologyService,
    StepReferenceValidator,
    QueryStepsUseCase,
    QueryStepByIdUseCase,
    QueryStepsByAgencyUseCase,
    CreateStepUseCase,
    UpdateStepUseCase,
    DeleteStepUseCase,
    ApplyModelConfigToAgencyAgentsUseCase,
    AgencyGraphMigrationSeed,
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
    AgencyGraphTopologyService,
  ],
})
export class StepsModule {}
