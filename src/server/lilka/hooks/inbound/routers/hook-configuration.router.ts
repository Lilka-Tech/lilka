import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { TRPCError } from '@trpc/server';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { Repository } from 'typeorm';
import { z } from 'zod';
import { DotAgentsMemoryHooksService } from '@/server/lilka/hooks/application/services/dotagents-memory-hooks.service';
import { DotAgentsMemoryScopeService } from '@/server/lilka/memories/domain/services/dotagents-memory-scope.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { DotAgentsMemoryHooksFileSchema } from '@/server/shared/dotagents/dotagents-memory.schema';
import { HookBundleInstallationService } from '../../application/services/hook-bundle-installation.service';
import {
  HookDefinitionListSchema,
  HookDefinitionResponseSchema,
  HookDotAgentsFileListSchema,
  HookDotAgentsFileSchema,
  HookDotAgentsImportResultSchema,
  HookDotAgentsProjectInputSchema,
  HookDotAgentsWriteInputSchema,
  HookExecutionInputSchema,
  HookExecutionPageSchema,
  HookIdInputSchema,
  HookMigrationDiagnosticsInputSchema,
  HookMigrationDiagnosticsSchema,
  HookMutationInputSchema,
  HookOwnerInputSchema,
  HookPreviewInputSchema,
  HookPreviewResponseSchema,
  HookValidationResponseSchema,
} from '../dtos/hook-configuration.dto';
import { HookConfigurationService } from '../hook-configuration.service';

@Router()
export class HookConfigurationRouter {
  constructor(
    private readonly hooks: HookConfigurationService,
    private readonly memoryHooks: DotAgentsMemoryHooksService,
    private readonly memoryScope: DotAgentsMemoryScopeService,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @Optional() private readonly bundleInstallation?: HookBundleInstallationService,
  ) {}

  @Query({
    input: z.object({ projectId: z.uuid() }),
    output: z.object({
      file: DotAgentsMemoryHooksFileSchema,
      sources: z.array(z.object({ scope: z.string(), path: z.string(), exists: z.boolean() })),
    }),
  })
  async readMemoryHooks(@Input() input: { projectId: string }) {
    const project = await this.projects.findOneBy({ id: input.projectId });
    if (!project) throw new NotFoundException(`Project not found: ${input.projectId}`);
    return this.memoryHooks.effective(await this.memoryScope.rootsForProject(project));
  }

  @Mutation({
    input: z.object({
      projectId: z.uuid(),
      scope: z.enum(['user', 'project', 'subproject']),
      subprojectPath: z.string().trim().min(1).max(512).optional(),
      file: DotAgentsMemoryHooksFileSchema,
    }),
    output: z.object({ path: z.string() }),
  })
  async writeMemoryHooks(
    @Input() input: {
      projectId: string;
      scope: 'user' | 'project' | 'subproject';
      subprojectPath?: string;
      file: z.infer<typeof DotAgentsMemoryHooksFileSchema>;
    },
  ) {
    const project = await this.projects.findOneBy({ id: input.projectId });
    if (!project) throw new NotFoundException(`Project not found: ${input.projectId}`);
    const roots = await this.memoryScope.rootsForProject(project);
    if (input.scope === 'user') return { path: await this.memoryHooks.write(this.memoryScope.userRoot(), input.file) };
    if (input.scope === 'subproject') {
      const root = roots.find((entry) => entry.scope === 'subproject' && (!input.subprojectPath || entry.root.includes(input.subprojectPath)));
      if (!root) throw new BadRequestException('Subproject is not registered for this project');
      return { path: await this.memoryHooks.write(root.root, input.file) };
    }
    const root = roots.find((entry) => entry.scope === 'project');
    if (!root) throw new BadRequestException('Project harness root is unavailable');
    return { path: await this.memoryHooks.write(root.root, input.file) };
  }

  @Query({ input: HookOwnerInputSchema, output: HookDefinitionListSchema })
  listHooks(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookOwnerInputSchema>) {
    return this.hooks.list(requireActor(ctx), input.owner).catch(throwHookError);
  }

  @Mutation({ input: HookMutationInputSchema, output: HookValidationResponseSchema })
  validateHookDraft(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookMutationInputSchema>) {
    requireActor(ctx);
    return this.hooks.validate(requireActor(ctx), input.draft).catch(throwHookError);
  }

  @Mutation({ input: HookMutationInputSchema, output: HookDefinitionResponseSchema })
  createHook(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookMutationInputSchema>) {
    return this.hooks.create(requireActor(ctx), input.draft).catch(throwHookError);
  }

  @Mutation({ input: HookMutationInputSchema, output: HookDefinitionResponseSchema })
  updateHook(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookMutationInputSchema>) {
    if (!input.expectedRevision || !input.id) throw new TRPCError({ code: 'BAD_REQUEST', message: 'HOOK_ID_AND_REVISION_REQUIRED' });
    return this.hooks.update(requireActor(ctx), input.id, input.expectedRevision, input.draft).catch(throwHookError);
  }

  @Mutation({
    input: z.object({
      projectId: z.uuid(),
      manifest: z.record(z.string(), z.unknown()),
      files: z.record(z.string(), z.string()),
      agentName: z.string().trim().min(1).max(200).optional(),
      resolution: z.enum(['compose', 'override']).optional(),
      source: z.string().trim().min(1).max(512).optional(),
    }),
  })
  installHookBundle(
    @Ctx() ctx: DesktopAuthenticatedContext,
    @Input()
    input: {
      projectId: string;
      manifest: Record<string, unknown>;
      files: Record<string, string>;
      agentName?: string;
      resolution?: 'compose' | 'override';
      source?: string;
    },
  ) {
    requireActor(ctx);
    if (!this.bundleInstallation) throw new BadRequestException('HOOK_BUNDLE_INSTALLATION_UNAVAILABLE');
    return this.bundleInstallation.install({ ...input, manifest: input.manifest as never }).catch(throwHookError);
  }

  @Mutation({ input: HookIdInputSchema })
  deleteHook(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookIdInputSchema>) {
    if (!input.expectedRevision) throw new TRPCError({ code: 'BAD_REQUEST', message: 'HOOK_REVISION_REQUIRED' });
    return this.hooks.delete(requireActor(ctx), input.id, input.expectedRevision).catch(throwHookError);
  }

  @Query({ input: HookPreviewInputSchema, output: HookPreviewResponseSchema })
  previewEffectiveHooks(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookPreviewInputSchema>) {
    return this.hooks.preview(requireActor(ctx), input).catch(throwHookError);
  }

  @Mutation({ input: HookPreviewInputSchema, output: HookPreviewResponseSchema })
  simulateHookDraft(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookPreviewInputSchema>) {
    if (!input.draft) throw new TRPCError({ code: 'BAD_REQUEST', message: 'HOOK_DRAFT_REQUIRED' });
    return this.hooks.preview(requireActor(ctx), input).catch(throwHookError);
  }

  @Query({ input: HookExecutionInputSchema, output: HookExecutionPageSchema })
  inspectHookExecutions(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookExecutionInputSchema>) {
    return this.hooks.executions(requireActor(ctx), input.projectId, input.cursor, input.limit, input).catch(throwHookError);
  }

  @Query({ input: HookDotAgentsProjectInputSchema, output: HookDotAgentsFileListSchema })
  listDotAgentsHookFiles(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookDotAgentsProjectInputSchema>) {
    return this.hooks.listDotAgentsFiles(requireActor(ctx), input.projectId).catch(throwHookError);
  }

  @Mutation({
    input: HookDotAgentsProjectInputSchema,
    output: z.object({ exported: z.number().int().nonnegative(), files: z.array(HookDotAgentsFileSchema) }),
  })
  exportDotAgentsProject(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookDotAgentsProjectInputSchema>) {
    return this.hooks.exportDotAgentsProject(requireActor(ctx), input.projectId).catch(throwHookError);
  }

  @Mutation({ input: HookDotAgentsProjectInputSchema, output: HookDotAgentsImportResultSchema })
  importDotAgentsHooks(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookDotAgentsProjectInputSchema>) {
    return this.hooks.importDotAgentsHooks(requireActor(ctx), input.projectId).catch(throwHookError);
  }

  @Mutation({ input: HookDotAgentsWriteInputSchema, output: HookDotAgentsFileSchema.extend({ imported: z.object({ created: z.boolean(), id: z.uuid() }) }) })
  writeDotAgentsHook(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookDotAgentsWriteInputSchema>) {
    return this.hooks.writeDotAgentsHook(requireActor(ctx), input.projectId, input.name, input.yaml, input.expectedYaml).catch(throwHookError);
  }

  @Mutation({ input: HookIdInputSchema, output: HookDotAgentsFileSchema })
  exportHookToDotAgents(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookIdInputSchema>) {
    return this.hooks.exportDotAgentsHook(requireActor(ctx), input.id).catch(throwHookError);
  }

  @Query({ input: HookMigrationDiagnosticsInputSchema, output: HookMigrationDiagnosticsSchema })
  hookMigrationDiagnostics(@Ctx() ctx: DesktopAuthenticatedContext, @Input() input: z.infer<typeof HookMigrationDiagnosticsInputSchema>) {
    return this.hooks.diagnostics(requireActor(ctx), input.owner).catch(throwHookError);
  }
}

export interface DesktopAuthenticatedContext {
  userId: string | null;
}

function requireActor(ctx: DesktopAuthenticatedContext): string {
  if (!ctx?.userId) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'AUTHENTICATION_REQUIRED' });
  return ctx.userId;
}

function throwHookError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
  if (error instanceof ForbiddenException) throw new TRPCError({ code: 'FORBIDDEN', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}
