import { Injectable } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { ActivatePromptVersionUseCase } from '../../domain/use-cases/activate-prompt-version.use-case';
import { CreatePromptUseCase } from '../../domain/use-cases/create-prompt.use-case';
import { CreatePromptVersionUseCase } from '../../domain/use-cases/create-prompt-version.use-case';
import { DeletePromptUseCase } from '../../domain/use-cases/delete-prompt.use-case';
import { ListPromptVersionsUseCase } from '../../domain/use-cases/list-prompt-versions.use-case';
import { QueryPromptsUseCase } from '../../domain/use-cases/query-prompts.use-case';
import { UpdatePromptUseCase } from '../../domain/use-cases/update-prompt.use-case';
import { PromptResponseSchema, PromptVariableSchema, PromptVersionResponseSchema } from '../dtos/prompt.dto';

@Router()
export class PromptRouter {
  constructor(
    private readonly createPrompt: CreatePromptUseCase,
    private readonly updatePrompt: UpdatePromptUseCase,
    private readonly deletePrompt: DeletePromptUseCase,
    private readonly queryPrompts: QueryPromptsUseCase,
    private readonly createPromptVersion: CreatePromptVersionUseCase,
    private readonly activatePromptVersion: ActivatePromptVersionUseCase,
    private readonly listPromptVersions: ListPromptVersionsUseCase,
  ) {}

  @Mutation({
    input: z.object({
      name: z.string(),
      description: z.string().optional(),
      projectId: z.string(),
      content: z.string(),
      variables: z.array(PromptVariableSchema).optional(),
    }),
    output: PromptResponseSchema,
  })
  async createPromptMutation(@Input() input: any) {
    return this.createPrompt.execute(input);
  }

  @Query({
    input: z.object({ projectId: z.string() }),
    output: z.array(PromptResponseSchema),
  })
  async queryPromptsQuery(@Input() input: { projectId: string }) {
    return this.queryPrompts.execute(input.projectId);
  }

  @Mutation({
    input: z.object({
      id: z.string(),
      name: z.string().optional(),
      description: z.string().optional(),
    }),
    output: PromptResponseSchema,
  })
  async updatePromptMutation(@Input() input: any) {
    return this.updatePrompt.execute(input.id, input);
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.boolean(),
  })
  async deletePromptMutation(@Input() input: { id: string }) {
    await this.deletePrompt.execute(input.id);
    return true;
  }

  @Mutation({
    input: z.object({
      promptId: z.string(),
      content: z.string(),
      variables: z.array(PromptVariableSchema).optional(),
      isActive: z.boolean().optional(),
    }),
    output: PromptVersionResponseSchema,
  })
  async createPromptVersionMutation(@Input() input: any) {
    return this.createPromptVersion.execute(input);
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.boolean(),
  })
  async activatePromptVersionMutation(@Input() input: { id: string }) {
    await this.activatePromptVersion.execute(input.id);
    return true;
  }

  @Query({
    input: z.object({ promptId: z.string() }),
    output: z.array(PromptVersionResponseSchema),
  })
  async listPromptVersionsQuery(@Input() input: { promptId: string }) {
    return this.listPromptVersions.execute(input.promptId);
  }
}
