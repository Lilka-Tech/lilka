import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StepEntity } from './domain/entities/step.entity';
import { StepRepository } from './domain/repositories/step.repository';
import { StepService } from './domain/services/step.service';
import { StepRouter } from './inbound/routers/step.router';

@Module({
  imports: [TypeOrmModule.forFeature([StepEntity])],
  providers: [StepRouter, StepRepository, StepService],
  exports: [StepService],
})
export class StepsModule {}
