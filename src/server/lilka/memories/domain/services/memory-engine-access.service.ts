import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { MemoryBackendKind, MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import { resolvePrivateMemoryPrincipal } from './private-memory-principal';

export type MemoryEngineAccessInput = {
  scopeType: MemoryStoreScopeType;
  projectId?: string | null;
  expectedPrincipal?: string | null;
  taskId?: string | null;
};

/** Identity, project authority and recursion guards are runtime rules, never engine prompts. */
@Injectable()
export class MemoryEngineAccessService {
  constructor(
    private readonly settings: GetOrCreateDefaultUserSettingsUseCase,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
  ) {}

  async resolve(input: MemoryEngineAccessInput, mutation: boolean | 'suggest' = false): Promise<ResolveMemoryStoreInput> {
    if (!Object.values(MemoryStoreScopeType).includes(input.scopeType)) throw new BadRequestException('Invalid memory engine scope');
    const principal = resolvePrivateMemoryPrincipal(await this.settings.execute());
    if (input.expectedPrincipal !== undefined && input.expectedPrincipal !== principal)
      throw new ConflictException('Active memory account changed; refresh the engine before continuing');
    if (input.taskId) {
      const task = await this.tasks.findOne({ where: { id: input.taskId as never } });
      if (!task || (input.projectId && task.projectId !== input.projectId)) throw new ForbiddenException('Engine task scope mismatch');
      if (mutation && task.triggerExecution?.curation) throw new ForbiddenException('Memory extraction cannot edit its own engine');
    }
    if (input.scopeType === MemoryStoreScopeType.USER)
      return { principalId: principal, backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: principal } };
    if (!input.projectId) throw new BadRequestException('Engine requires the active project');
    const project = await this.projects.findOne({ where: { id: input.projectId as never } });
    if (!project) throw new BadRequestException('Engine project not found');
    if (mutation === true && project.remoteId && project.ownerId !== principal)
      throw new ForbiddenException('Only the verified project owner may activate or configure the shared engine');
    return { principalId: principal, backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.PROJECT, id: project.id }, project };
  }
}
