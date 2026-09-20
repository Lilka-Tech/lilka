import { BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { MemoryBackendKind, MemoryStoreScopeType } from '../../domain/memory-runtime.types';
import { renderMemoryContextBundle } from '../../domain/services/memory-context.types';
import { MemoryRuntimeInstallService } from '../../domain/services/memory-runtime-install.service';
import { resolvePrivateMemoryPrincipal } from '../../domain/services/private-memory-principal';
import { ScopedMemoryMcpGateway } from '../../domain/services/scoped-memory-mcp-gateway.service';
import { BuildMemoryContextUseCase } from '../../domain/use-cases/build-memory-context.use-case';
import {
  type BuildMemoryContextInput,
  BuildMemoryContextResponseSchema,
  BuildMemoryContextSchema,
  type ExecuteMemoryRuntimeOperationInput,
  ExecuteMemoryRuntimeOperationSchema,
  type ExportProjectMemoryInput,
  ExportProjectMemoryResponseSchema,
  ExportProjectMemorySchema,
  MemoryRuntimeBindingSchema,
  type MemoryRuntimeInstallInput,
  MemoryRuntimeInstallResponseSchema,
  MemoryRuntimeInstallSchema,
  MemoryRuntimeOperationResponseSchema,
  MemoryRuntimeOverviewSchema,
  type MemoryRuntimeTargetInput,
  MemoryRuntimeTargetSchema,
  MemoryRuntimeToolsSchema,
} from '../dtos/memory.dto';

@Router()
export class MemoryRouter {
  constructor(
    private readonly buildMemoryContextUseCase: BuildMemoryContextUseCase,
    private readonly getUserSettings: GetOrCreateDefaultUserSettingsUseCase,
    private readonly memoryRuntimes: MemoryRuntimeInstallService,
    private readonly memoryGateway: ScopedMemoryMcpGateway,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
  ) {}

  @Query({ input: MemoryRuntimeTargetSchema, output: MemoryRuntimeBindingSchema })
  async queryRuntimeStatus(@Input() input: MemoryRuntimeTargetInput) {
    const target = await this.runtimeTarget(input);
    const binding = await this.memoryGateway.status({ backend: input.backend, ...target });
    return { ...binding, scopeType: binding.scope.type, scopeId: binding.scope.id };
  }

  @Mutation({ input: MemoryRuntimeInstallSchema, output: MemoryRuntimeInstallResponseSchema })
  installRuntime(@Input() input: MemoryRuntimeInstallInput) {
    return this.memoryRuntimes.install(input.backend);
  }

  @Query({ input: MemoryRuntimeTargetSchema, output: MemoryRuntimeToolsSchema })
  async queryRuntimeTools(@Input() input: MemoryRuntimeTargetInput) {
    const target = await this.runtimeTarget(input);
    const tools = await this.memoryGateway.listTools({ backend: input.backend, ...target, access: ['read', 'write'] });
    const binding = await this.memoryGateway.status({ backend: input.backend, ...target });
    return { binding: { ...binding, scopeType: binding.scope.type, scopeId: binding.scope.id }, tools };
  }

  @Query({ input: MemoryRuntimeTargetSchema, output: MemoryRuntimeOverviewSchema })
  async queryRuntimeOverview(@Input() input: MemoryRuntimeTargetInput) {
    const target = await this.runtimeTarget(input);
    const operation = 'memory_briefing';
    const content = await this.memoryGateway.callTool({ backend: input.backend, ...target, access: ['read'], name: operation, args: {} });
    return { backend: input.backend, operation, content: renderToolContent(content) };
  }

  /** User-facing local management API; scope is fixed server-side, as in the agent tool path. */
  @Mutation({ input: ExecuteMemoryRuntimeOperationSchema, output: MemoryRuntimeOperationResponseSchema })
  async executeRuntimeOperation(@Input() input: ExecuteMemoryRuntimeOperationInput) {
    const target = await this.runtimeTarget(input);
    const content = await this.memoryGateway.callTool({
      backend: input.backend,
      ...target,
      access: ['read', 'write', 'forget'],
      name: input.operation,
      args: input.arguments,
    });
    return { content };
  }

  @Mutation({ input: ExportProjectMemorySchema, output: ExportProjectMemoryResponseSchema })
  async importProjectMemory(@Input() input: ExportProjectMemoryInput) {
    const target = await this.runtimeTarget({ backend: MemoryBackendKind.OPERATIONAL, scopeType: MemoryStoreScopeType.PROJECT, projectId: input.projectId });
    const result = await this.memoryGateway.importProjectMemory({ backend: MemoryBackendKind.OPERATIONAL, ...target });
    return { projectId: input.projectId, backends: [{ backend: MemoryBackendKind.OPERATIONAL, files: result.files, skipped: result.files === 0 }] };
  }

  @Query({ input: BuildMemoryContextSchema, output: BuildMemoryContextResponseSchema })
  async buildMemoryContext(@Input() input: BuildMemoryContextInput) {
    const settings = await this.getUserSettings.execute();
    const context = await this.buildMemoryContextUseCase.execute({ ...input, userProfileId: resolvePrivateMemoryPrincipal(settings) });
    return { context: renderMemoryContextBundle(context) };
  }

  /** Share project memory into the project's Git by exporting each backend's
   * source-of-truth text into `<portable-root>/memories/`. Runs under the exclusive
   * stopped-store lease so the export is a consistent point-in-time copy. */
  @Mutation({ input: ExportProjectMemorySchema, output: ExportProjectMemoryResponseSchema })
  async exportProjectMemory(@Input() input: ExportProjectMemoryInput) {
    const project = await this.projects.findOne({ where: { id: input.projectId as never } });
    if (!project) throw new BadRequestException('Project not found');
    const scope = { type: MemoryStoreScopeType.PROJECT, id: input.projectId } as const;
    const backends: Array<{ backend: MemoryBackendKind; files: number; skipped: boolean }> = [];
    for (const backend of [MemoryBackendKind.OPERATIONAL]) {
      const target = { backend, scope, project };
      if (!(await this.memoryGateway.hasStore(target))) {
        backends.push({ backend, files: 0, skipped: true });
        continue;
      }
      const { files } = await this.memoryGateway.exportProjectMemory(target);
      backends.push({ backend, files, skipped: false });
    }
    return { projectId: input.projectId, backends };
  }

  private async runtimeTarget(input: MemoryRuntimeTargetInput) {
    if (input.scopeType === MemoryStoreScopeType.USER) {
      const settings = await this.getUserSettings.execute();
      return { scope: { type: MemoryStoreScopeType.USER, id: resolvePrivateMemoryPrincipal(settings) } as const };
    }
    if (!input.projectId) throw new BadRequestException('Project memory requires the active project id');
    const project = await this.projects.findOne({ where: { id: input.projectId as never } });
    if (!project) throw new BadRequestException('Project not found');
    return { scope: { type: MemoryStoreScopeType.PROJECT, id: input.projectId } as const, project };
  }
}

function renderToolContent(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (item && typeof item === 'object' && 'text' in item && typeof item.text === 'string') return item.text;
        return JSON.stringify(item, null, 2);
      })
      .join('\n');
  }
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}
