import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WorkspaceRootPromotionService } from '../../domain/services/workspace-root-promotion.service';

@Injectable()
export class WorkspaceRootPromotionRecoverySeed implements OnApplicationBootstrap {
  constructor(
    private readonly promotions: WorkspaceRootPromotionService,
    @InjectPinoLogger(WorkspaceRootPromotionRecoverySeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.promotions.recover();
    } catch (error) {
      this.logger.warn(`Workspace root promotion recovery failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
