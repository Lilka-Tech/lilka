import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ToolCallPermissionEntity } from '../../domain/entities/tool-call-permission.entity';
import { ToolCallPermissionRepository } from '../../domain/repositories/tool-call-permission.repository';

@Injectable()
export class ToolCallPermissionRepositoryAdapter implements ToolCallPermissionRepository {
  constructor(
    @InjectRepository(ToolCallPermissionEntity)
    private readonly repository: Repository<ToolCallPermissionEntity>,
    @InjectPinoLogger(ToolCallPermissionRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async givePermission(permission: ToolCallPermissionEntity): Promise<ToolCallPermissionEntity> {
    this.logger.info(`Giving tool-call permission for agent ${permission.agentId}`);

    const existing =
      permission.kind === 'advisor' && permission.advisorAgentId
        ? await this.repository.findOneBy({ agentId: permission.agentId, kind: permission.kind, advisorAgentId: permission.advisorAgentId })
        : null;
    const result = await this.repository.save(existing ? { ...existing, advisorPolicy: permission.advisorPolicy ?? existing.advisorPolicy } : permission);

    this.logger.info(`Given tool-call permission ${result.id}`);

    return result;
  }

  async removePermission(entity: ToolCallPermissionEntity): Promise<void> {
    this.logger.info(`Removing tool-call permission for agent ${entity.agentId}`);

    await this.repository.delete({
      agentId: entity.agentId,
      kind: entity.kind,
      ...(entity.toolId ? { toolId: entity.toolId } : {}),
      ...(entity.mcpId ? { mcpId: entity.mcpId } : {}),
      ...(entity.skillId ? { skillId: entity.skillId } : {}),
      ...(entity.advisorAgentId ? { advisorAgentId: entity.advisorAgentId } : {}),
    });

    this.logger.info(`Removed tool-call permission for agent ${entity.agentId}`);
  }
}
