import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionModule } from '@/server/modules/execution/execution.module';
import { StepsModule } from '@/server/modules/steps/steps.module';
import { AgencyEntity } from './domain/entities/agency.entity';
import { AgencyService } from './domain/services/agency.service';
import { AgencyRouter } from './inbound/routers/agency.router';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyEntity]), StepsModule, ExecutionModule],
  providers: [AgencyRouter, AgencyService],
  exports: [AgencyService],
})
export class AgencyModule {}
