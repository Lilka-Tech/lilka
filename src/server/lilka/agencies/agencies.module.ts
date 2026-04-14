import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { EventPublisherAdapter } from '@/server/shared/common/events/event-publisher.adapter';
import { EventsModule } from '@/server/shared/common/events/events.module';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { AgencyServiceContract } from './domain/contracts/agency-service.contract';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { StepContract } from './domain/contracts/step.contract';
import { AgencyEntity } from './domain/entities/agency.entity';
import { AgencyRepository } from './domain/repositories/agency.repository';
import { AgencyService } from './domain/services/agency.service';
import { AgencyOutputWriterService } from './domain/services/agency-output-writer.service';
import { AgencyFormatter } from './inbound/formatters/agency.formatter';
import { AgencyRouter } from './inbound/routers/agency.router';
import { AgencyAdapter } from './outbound/adapters/agency.adapter';
import { StepAdapter } from './outbound/adapters/step.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([AgencyEntity]), StepsModule, EventsModule],
  providers: [
    AgencyRouter,
    AgencyRepository,
    AgencyService,
    AgencyOutputWriterService,
    AgencyFormatter,
    DomainErrorMapper,
    AgencyAdapter,
    {
      provide: AgencyServiceContract,
      useClass: AgencyAdapter,
    },
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
    {
      provide: StepContract,
      useClass: StepAdapter,
    },
  ],
  exports: [AgencyService, AgencyServiceContract],
})
export class AgencyModule {}
