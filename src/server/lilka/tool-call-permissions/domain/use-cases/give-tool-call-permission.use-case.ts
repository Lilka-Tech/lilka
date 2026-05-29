import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolCallPermissionEntity } from '../entities/tool-call-permission.entity';
import { ToolCallPermissionRepository } from '../repositories/tool-call-permission.repository';

@Injectable()
export class GiveToolCallPermissionUseCase {
  constructor(
    @InjectPinoLogger(GiveToolCallPermissionUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: ToolCallPermissionRepository,
  ) {}

  async execute(entity: ToolCallPermissionEntity): Promise<ToolCallPermissionEntity> {
    this.logger.info(`Giving tool-call permission for agent ${entity.agentId} at tool ${entity.toolId}`);

    const result = await this.repository.givePermission(entity);

    this.logger.info(`Granted tool-call permission for agent ${entity.agentId} at tool ${entity.toolId}`);

    return result;
  }
}
