import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionRepository } from '@/server/lilka/tool-call-permissions/domain/repositories/tool-call-permission.repository';
import { CapabilityPermissionPolicyService } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

@Injectable()
export class GiveToolCallPermissionUseCase {
  constructor(
    @InjectPinoLogger(GiveToolCallPermissionUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: ToolCallPermissionRepository,
    @InjectRepository(AgentEntity) private readonly agents: Repository<AgentEntity>,
    private readonly capabilityPolicy: CapabilityPermissionPolicyService,
  ) {}

  async execute(entity: ToolCallPermissionEntity): Promise<ToolCallPermissionEntity> {
    this.logger.info(
      `Giving tool-call permission: agentId=${entity.agentId}, kind=${entity.kind}, toolId=${entity.toolId}, mcpId=${entity.mcpId}, skillId=${entity.skillId}`,
    );

    this.validateTarget(entity);
    const agent = await this.agents.findOneBy({ id: entity.agentId });
    if (!agent) throw new NotFoundException(`Agent with id ${entity.agentId} not found`);
    await this.capabilityPolicy.assertSelectable([entity], agent.scopeProjectId);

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
