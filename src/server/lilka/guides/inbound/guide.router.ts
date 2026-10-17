import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { throwDomainError } from '@/server/shared/trpc/domain-error';
import { GuideService } from '../application/guide.service';
import { GuideTypeService } from '../application/guide-type.service';
import type { GuideEntity } from '../domain/entities/guide.entity';
import {
  GuideBindingInputSchema,
  type GuideCreateInput,
  GuideCreateSchema,
  GuideDeleteSchema,
  GuideListSchema,
  GuideMutationResultSchema,
  GuideProjectInputSchema,
  GuideResponseSchema,
  GuideTypeCreateSchema,
  GuideTypeDeleteSchema,
  GuideTypeListSchema,
  GuideTypeRenameSchema,
  GuideUnbindInputSchema,
  type GuideUpdateInput,
  GuideUpdateSchema,
} from './guide.schemas';

@Router()
export class GuideRouter {
  constructor(
    private readonly guides: GuideService,
    private readonly guideTypes: GuideTypeService,
  ) {}

  @Query({ input: GuideProjectInputSchema, output: GuideTypeListSchema })
  async listGuideTypes(@Input() input: { projectId: string }) {
    return (await this.guideTypes.list(input.projectId)).map((type) => ({
      ...type,
      createdAt: type.createdAt.toISOString(),
      updatedAt: type.updatedAt.toISOString(),
    }));
  }

  @Mutation({ input: GuideTypeCreateSchema, output: GuideTypeListSchema.element })
  async createGuideType(@Input() input: { projectId: string; slug: string; displayName: string; description?: string }) {
    const type = await this.guideTypes.create(input);
    return { ...type, createdAt: type.createdAt.toISOString(), updatedAt: type.updatedAt.toISOString() };
  }

  @Mutation({ input: GuideTypeRenameSchema, output: GuideTypeListSchema.element })
  async renameGuideType(@Input() input: { projectId: string; slug: string; nextSlug: string; displayName: string; description?: string }) {
    const type = await this.guideTypes.rename(input);
    return { ...type, createdAt: type.createdAt.toISOString(), updatedAt: type.updatedAt.toISOString() };
  }

  @Mutation({ input: GuideTypeDeleteSchema, output: GuideMutationResultSchema })
  async deleteGuideType(@Input() input: { projectId: string; slug: string }) {
    await this.guideTypes.remove(input.projectId, input.slug);
    return { success: true };
  }

  @Query({ input: GuideProjectInputSchema, output: GuideListSchema })
  async listGuides(@Input() input: { projectId: string }) {
    try {
      return await Promise.all((await this.guides.list(input.projectId)).map((guide) => this.response(guide)));
    } catch (error) {
      throwDomainError(error);
    }
  }

  @Mutation({ input: GuideCreateSchema, output: GuideResponseSchema })
  async createGuide(@Input() input: GuideCreateInput) {
    try {
      return await this.response(await this.guides.create(input));
    } catch (error) {
      throwDomainError(error);
    }
  }

  @Mutation({ input: GuideUpdateSchema, output: GuideResponseSchema })
  async updateGuide(@Input() input: GuideUpdateInput) {
    try {
      return await this.response(await this.guides.update(input));
    } catch (error) {
      throwDomainError(error);
    }
  }

  @Mutation({ input: GuideDeleteSchema, output: GuideMutationResultSchema })
  async deleteGuide(@Input() input: { id: string; projectId: string }) {
    try {
      await this.guides.remove(input.id, input.projectId);
      return { success: true };
    } catch (error) {
      throwDomainError(error);
    }
  }

  @Mutation({ input: GuideBindingInputSchema, output: GuideMutationResultSchema })
  async bindGuide(@Input() input: { projectId: string; guideId: string; agentId: string; alwaysLoadForAgent: boolean }) {
    try {
      await this.guides.bind(input.projectId, input.guideId, input.agentId, input.alwaysLoadForAgent);
      return { success: true };
    } catch (error) {
      throwDomainError(error);
    }
  }

  @Mutation({ input: GuideUnbindInputSchema, output: GuideMutationResultSchema })
  async unbindGuide(@Input() input: { projectId: string; guideId: string; agentId: string }) {
    try {
      await this.guides.unbind(input.projectId, input.guideId, input.agentId);
      return { success: true };
    } catch (error) {
      throwDomainError(error);
    }
  }

  private async response(guide: GuideEntity) {
    let content = '';
    let available = true;
    try {
      content = await this.guides.content(guide);
    } catch {
      available = false;
    }
    return {
      ...guide,
      managedContent: guide.sourceType === 'managed' ? guide.managedContent : null,
      resolvedContent: guide.isProtected && available ? content : null,
      estimatedTokens: Math.ceil(content.length / 4),
      available,
      bindings: (guide.bindings ?? []).map((binding) => ({ id: binding.id, agentId: binding.agentId, alwaysLoadForAgent: binding.alwaysLoadForAgent })),
      revisions: (await this.guides.history(guide.id, guide.projectId)).map((revision) => ({
        version: revision.version,
        contentHash: revision.contentHash,
        snapshot: revision.snapshot,
        createdAt: revision.createdAt.toISOString(),
      })),
      createdAt: guide.createdAt.toISOString(),
      updatedAt: guide.updatedAt.toISOString(),
    };
  }
}
