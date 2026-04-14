import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisherAdapter } from '@/server/shared/common/events/event-publisher.adapter';
import { EventsModule } from '@/server/shared/common/events/events.module';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { StepServiceContract } from './domain/contracts/step-service.contract';
import { StepEntity } from './domain/entities/step.entity';
import { StepRepository } from './domain/repositories/step.repository';
import { StepService } from './domain/services/step.service';
import { StepFormatter } from './inbound/formatters/step.formatter';
import { StepRouter } from './inbound/routers/step.router';
import { StepAdapter } from './outbound/adapters/step.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([StepEntity]), EventsModule],
  providers: [
    StepRouter,
    StepFormatter,
    StepRepository,
    StepService,
    StepAdapter,
    {
      provide: StepServiceContract,
      useClass: StepAdapter,
    },
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
  ],
  exports: [StepService, StepServiceContract],
})
export class StepsModule {}
