import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolCallPermissionEntity } from '../entities/tool-call-permission.entity';
import { ToolCallPermissionRepository } from '../repositories/tool-call-permission.repository';

@Injectable()
export class RemoveToolCallPermissionUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: ToolCallPermissionRepository,
  ) {}

  async execute(permission: ToolCallPermissionEntity): Promise<void> {
    this.logger.info(`Removing tool-call permission for agent ${permission.agentId} at tool ${permission.toolId}`);

    await this.repository.removePermission(permission);

    this.logger.info(`Removed tool-call permission for agent ${permission.agentId} at tool ${permission.toolId}`);
  }
}
