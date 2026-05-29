import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MemoryStrategyEntity } from './domain/entities/memory-strategy.entity';
import { MemoryStrategyRepository } from './domain/repositories/memory-strategy.repository';
import { QueryMemoryStrategiesUseCase } from './domain/use-cases/query-memory-strategies.use-case';
import { QueryMemoryStrategyByIdUseCase } from './domain/use-cases/query-memory-strategy-by-id.use-case';
import { UpdateMemoryStrategyUseCase } from './domain/use-cases/update-memory-strategy.use-case';
import { MemoryStrategyRouter } from './inbound/routers/memory-strategy.router';
import { MemoryStrategySeed } from './outbound/seed/memory-strategy.seed';

@Module({
  imports: [TypeOrmModule.forFeature([MemoryStrategyEntity])],
  providers: [
    MemoryStrategyRouter,
    MemoryStrategyRepository,
    QueryMemoryStrategiesUseCase,
    QueryMemoryStrategyByIdUseCase,
    UpdateMemoryStrategyUseCase,
    MemoryStrategySeed,
  ],
  exports: [MemoryStrategyRepository, QueryMemoryStrategiesUseCase, QueryMemoryStrategyByIdUseCase],
})
export class MemoryStrategiesModule {}
