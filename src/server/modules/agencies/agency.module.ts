import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionModule } from '@/server/modules/execution/execution.module';
import { StepsModule } from '@/server/modules/steps/steps.module';
import { AgencyExecutionRegistrar } from './domain/adapters/agency-execution.registrar';
import { AgencyWorkspaceRegistrar } from './domain/adapters/workspace-data.registrar';
import { AgencyEntity } from './domain/entities/agency.entity';
import { AgencyDeletionService } from './domain/services/agency-deletion.service';
import { AgencyOutputWriterService } from './domain/services/agency-output-writer.service';
import { AgencyService } from './domain/services/agency.service';
import { AgencyRouter } from './inbound/routers/agency.router';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyEntity]), StepsModule, ExecutionModule],
  providers: [AgencyRouter, AgencyService, AgencyOutputWriterService, AgencyDeletionService, AgencyExecutionRegistrar, AgencyWorkspaceRegistrar],
  exports: [AgencyService],
})
export class AgencyModule {}
