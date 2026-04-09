import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentToolPermissionEntity } from '../entities/agent-tool-permission.entity';
import { AgentEntity } from '../entities/agent.entity';
import { SkillEntity } from '@/server/modules/lilka/skills/domain/entities/skill.entity';

export interface ToolPermissionInput {
  toolId: string;
  needsApproval: boolean;
}

@Injectable()
export class AgentRelationsService {
  constructor(
    @InjectRepository(AgentToolPermissionEntity)
    private readonly toolPermissionRepository: Repository<AgentToolPermissionEntity>,
    @InjectRepository(AgentEntity)
    private readonly agentRepository: Repository<AgentEntity>,
  ) {}

  async updateToolPermissions(agentId: string, permissions: ToolPermissionInput[]): Promise<void> {
    await this.toolPermissionRepository.delete({ agentId });
    if (permissions.length > 0) {
      const entities = permissions.map((p) => {
        const entity = new AgentToolPermissionEntity();
        entity.agentId = agentId;
        entity.toolId = p.toolId;
        entity.needsApproval = p.needsApproval;
        return entity;
      });
      await this.toolPermissionRepository.save(entities);
    }
  }

  async createToolPermissions(agentId: string, permissions: ToolPermissionInput[]): Promise<void> {
    if (permissions.length > 0) {
      const entities = permissions.map((p) => {
        const entity = new AgentToolPermissionEntity();
        entity.agentId = agentId;
        entity.toolId = p.toolId;
        entity.needsApproval = p.needsApproval;
        return entity;
      });
      await this.toolPermissionRepository.save(entities);
    }
  }

  async resolveSkills(skillIds: string[]): Promise<SkillEntity[]> {
    if (!skillIds.length) return [];
    return this.agentRepository.manager.getRepository(SkillEntity).findByIds(skillIds);
  }
}
