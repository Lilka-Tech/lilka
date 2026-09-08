import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { UUID } from '@/server/shared/types/uuid';

/** Commands use their current template at execution; deleted or moved resources fail closed. */
@Injectable()
export class CommandTaskValidationService {
  constructor(
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @InjectRepository(CommandEntity) private readonly commands: Repository<CommandEntity>,
    @InjectRepository(AgentEntity) private readonly agents: Repository<AgentEntity>,
  ) {}

  async validate(task: { projectId?: string | null; commandId?: string | null; agentId?: string | null }): Promise<void> {
    if (!task.projectId || !task.commandId || !task.agentId) {
      throw new BadRequestException('Tarefas de comando exigem projectId, commandId e agentId. O comando pode ter sido excluído.');
    }
    const project = await this.projects.findOne({ where: { id: task.projectId } });
    if (!project) throw new NotFoundException('Projeto da tarefa não encontrado.');
    const command = await this.commands.findOne({ where: { id: task.commandId as UUID, projectId: task.projectId as UUID } });
    if (!command) throw new NotFoundException('Comando não encontrado neste projeto.');
    const agent = await this.agents.findOne({ where: { id: task.agentId as UUID, scopeProjectId: task.projectId as UUID } });
    if (!agent) throw new NotFoundException('Agente executor não encontrado neste projeto.');
  }
}
