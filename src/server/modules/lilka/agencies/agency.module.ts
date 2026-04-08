import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StepsModule } from '@/server/modules/lilka/steps/steps.module';
import { AgencyEntity } from './domain/entities/agency.entity';
import { AgencyDeletionService } from './domain/services/agency-deletion.service';
import { AgencyOutputWriterService } from './domain/services/agency-output-writer.service';
import { AgencyService } from './domain/services/agency.service';
import { AgencyRouter } from './inbound/routers/agency.router';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyEntity]), StepsModule],
  providers: [AgencyRouter, AgencyService, AgencyOutputWriterService, AgencyDeletionService],
  exports: [AgencyService],
})
export class AgencyModule {}
