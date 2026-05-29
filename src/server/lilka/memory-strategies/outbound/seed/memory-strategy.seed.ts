import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MemoryStrategyRepository } from '../../domain/repositories/memory-strategy.repository';
import { MEMORY_STRATEGY_CONFIGS } from './memory-strategies.config';

@Injectable()
export class MemoryStrategySeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(MemoryStrategySeed.name)
    private readonly logger: PinoLogger,
    private readonly repository: MemoryStrategyRepository,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.seed();
  }

  async seed(): Promise<void> {
    for (const config of MEMORY_STRATEGY_CONFIGS) {
      const existing = await this.repository.findByKind(config.kind);
      if (existing) continue;
      const strategy = await this.repository.save({ ...config });
      this.logger.info(`Created memory strategy ${strategy.kind}`);
    }
  }
}
