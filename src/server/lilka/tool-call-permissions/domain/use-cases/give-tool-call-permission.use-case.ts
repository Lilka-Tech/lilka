import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolCallPermissionKind } from '../../../../shared/enums/tools/tool-call-permission-kind.enum';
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
    this.logger.info(
      `Giving tool-call permission: agentId=${entity.agentId}, kind=${entity.kind}, toolId=${entity.toolId}, mcpId=${entity.mcpId}, skillId=${entity.skillId}`,
    );

    this.validateTarget(entity);

    const result = await this.repository.givePermission(entity);

    this.logger.info(`Granted tool-call permission with id ${result.id}`);

    return result;
  }

  private validateTarget(entity: ToolCallPermissionEntity): void {
    if (entity.kind === ToolCallPermissionKind.TOOL && !entity.toolId) {
      throw new BadRequestException('Tool permission requires a toolId');
    }
    if (entity.kind === ToolCallPermissionKind.MCP && !entity.mcpId) {
      throw new BadRequestException('MCP permission requires an mcpId');
    }
    if (entity.kind === ToolCallPermissionKind.SKILL && !entity.skillId) {
      throw new BadRequestException('Skill permission requires a skillId');
    }
  }
}
