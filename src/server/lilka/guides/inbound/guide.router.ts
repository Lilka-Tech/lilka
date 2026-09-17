import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { throwDomainError } from '@/server/shared/trpc/domain-error';
import { GuideService } from '../application/guide.service';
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
  GuideUnbindInputSchema,
  type GuideUpdateInput,
  GuideUpdateSchema,
} from './guide.schemas';

@Router()
export class GuideRouter {
  constructor(private readonly guides: GuideService) {}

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
  async bindGuide(@Input() input: { projectId: string; guideId: string; agentId: string; mode: 'available' | 'required' }) {
    try {
      await this.guides.bind(input.projectId, input.guideId, input.agentId, input.mode);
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
      estimatedTokens: Math.ceil(content.length / 4),
      available,
      bindings: (guide.bindings ?? []).map((binding) => ({ id: binding.id, agentId: binding.agentId, mode: binding.mode })),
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
