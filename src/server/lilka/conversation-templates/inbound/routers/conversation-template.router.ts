import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { CreateTemplateUseCase } from '../../domain/use-cases/create-template.use-case';
import { DeleteTemplateUseCase } from '../../domain/use-cases/delete-template.use-case';
import { QueryTemplatesByProjectUseCase } from '../../domain/use-cases/query-templates-by-project.use-case';
import { UpdateTemplateUseCase } from '../../domain/use-cases/update-template.use-case';

const ListByProjectSchema = z.object({ projectId: z.string() });
const CreateSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  agentId: z.string().nullish(),
  starterPrompt: z.string(),
});
const UpdateSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  description: z.string().nullish(),
  agentId: z.string().nullish(),
  starterPrompt: z.string().optional(),
});
const DeleteSchema = z.object({ id: z.string() });

@Router()
export class ConversationTemplateRouter {
  constructor(
    private readonly createTemplateUseCase: CreateTemplateUseCase,
    private readonly queryTemplatesByProjectUseCase: QueryTemplatesByProjectUseCase,
    private readonly updateTemplateUseCase: UpdateTemplateUseCase,
    private readonly deleteTemplateUseCase: DeleteTemplateUseCase,
  ) {}

  @Query({ input: ListByProjectSchema })
  async listByProject(@Input() input: z.infer<typeof ListByProjectSchema>) {
    return this.queryTemplatesByProjectUseCase.execute(input.projectId);
  }

  @Mutation({ input: CreateSchema })
  async create(@Input() input: z.infer<typeof CreateSchema>) {
    return this.createTemplateUseCase.execute(input);
  }

  @Mutation({ input: UpdateSchema })
  async update(@Input() input: z.infer<typeof UpdateSchema>) {
    const { id, ...data } = input;
    await this.updateTemplateUseCase.execute(id, data);
    return { success: true };
  }

  @Mutation({ input: DeleteSchema })
  async delete(@Input() input: z.infer<typeof DeleteSchema>) {
    await this.deleteTemplateUseCase.execute(input.id);
    return { success: true };
  }
}
