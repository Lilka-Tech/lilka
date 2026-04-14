import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateModelInput,
  MutationCreateModelInput,
  MutationCreateModelOutput,
  MutationDeleteModelInput,
  MutationDeleteModelOutput,
  MutationUpdateModelInput,
  MutationUpdateModelOutput,
  QueryModelByIdInput,
  QueryModelByIdOutput,
  QueryModelsByProviderInput,
  QueryModelsByProviderOutput,
  QueryModelsOutput,
} from '@/server/lilka/models/domain/dtos/model.dto';
import { ModelType } from '@/server/shared/domain/enums/model-type.enum';
import { CreateModelUseCase } from '../../domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from '../../domain/use-cases/delete-model.use-case';
import { QueryModelByIdUseCase } from '../../domain/use-cases/query-model-by-id.use-case';
import { QueryModelsUseCase } from '../../domain/use-cases/query-models.use-case';
import { QueryModelsByProviderUseCase } from '../../domain/use-cases/query-models-by-provider.use-case';
import { UpdateModelUseCase } from '../../domain/use-cases/update-model.use-case';
import { ModelFormatter } from '../formatters/model.formatter';

@Router({ alias: 'modelRouter' })
export class ModelRouter {
  constructor(
    private readonly queryModelsUseCase: QueryModelsUseCase,
    private readonly queryModelByIdUseCase: QueryModelByIdUseCase,
    private readonly queryModelsByProviderUseCase: QueryModelsByProviderUseCase,
    private readonly createModelUseCase: CreateModelUseCase,
    private readonly updateModelUseCase: UpdateModelUseCase,
    private readonly deleteModelUseCase: DeleteModelUseCase,
    private readonly modelFormatter: ModelFormatter,
  ) {}

  @Query({
    output: QueryModelsOutput,
  })
  async queryModels() {
    const models = await this.queryModelsUseCase.execute();
    return this.modelFormatter.toDtoList(models);
  }

  @Query({
    input: QueryModelByIdInput,
    output: QueryModelByIdOutput,
  })
  async queryModelById(@Input() id: string) {
    const model = await this.queryModelByIdUseCase.execute(id);
    return model ? this.modelFormatter.toDto(model) : null;
  }

  @Query({
    input: QueryModelsByProviderInput,
    output: QueryModelsByProviderOutput,
  })
  async queryModelsByProvider(@Input() providerId: string) {
    const models = await this.queryModelsByProviderUseCase.execute(providerId);
    return this.modelFormatter.toDtoList(models);
  }

  @Mutation({
    input: MutationCreateModelInput,
    output: MutationCreateModelOutput,
  })
  async createModel(@Input() data: CreateModelInput) {
    const model = await this.createModelUseCase.execute(data);
    return this.modelFormatter.toDto(model);
  }

  @Mutation({
    input: MutationUpdateModelInput,
    output: MutationUpdateModelOutput,
  })
  async updateModel(@Input() data: { id: string; name?: string; type?: ModelType }) {
    const model = await this.updateModelUseCase.execute(data.id, data);
    return model ? this.modelFormatter.toDto(model) : null;
  }

  @Mutation({
    input: MutationDeleteModelInput,
    output: MutationDeleteModelOutput,
  })
  deleteModel(@Input() id: string) {
    return this.deleteModelUseCase.execute(id);
  }
}
