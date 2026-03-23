import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionEntity } from './domain/entities/execution.entity';
import { ExecutionService } from './domain/services/execution.service';
import { ExecutionRouter } from './inbound/routers/execution.router';

@Module({
  imports: [TypeOrmModule.forFeature([ExecutionEntity])],
  providers: [ExecutionRouter, ExecutionService],
  exports: [ExecutionService],
})
export class ExecutionModule {}
