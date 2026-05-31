import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MemoryStrategyEntity } from './domain/entities/memory-strategy.entity';
import { MemoryStrategyRepository } from './domain/repositories/memory-strategy.repository';
import { MemoryStrategyPolicyService } from './domain/services/memory-strategy-policy.service';
import { QueryMemoryStrategiesUseCase } from './domain/use-cases/query-memory-strategies.use-case';
import { QueryMemoryStrategyByIdUseCase } from './domain/use-cases/query-memory-strategy-by-id.use-case';
import { UpdateMemoryStrategyUseCase } from './domain/use-cases/update-memory-strategy.use-case';
import { ExternalMcpMemoryModule } from './external-mcp-memory.module';
import { MemoryStrategyRouter } from './inbound/routers/memory-strategy.router';
import { MemoryStrategySeed } from './outbound/seed/memory-strategy.seed';

@Module({
  imports: [TypeOrmModule.forFeature([MemoryStrategyEntity]), ExternalMcpMemoryModule],
  providers: [
    MemoryStrategyRouter,
    MemoryStrategyRepository,
    MemoryStrategyPolicyService,
    QueryMemoryStrategiesUseCase,
    QueryMemoryStrategyByIdUseCase,
    UpdateMemoryStrategyUseCase,
    MemoryStrategySeed,
  ],
  exports: [MemoryStrategyRepository, MemoryStrategyPolicyService],
})
export class MemoryStrategiesModule {}
