import { Inject } from '@nestjs/common';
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
import { ModelService } from '../../domain/services/model.service';

@Router({ alias: 'modelRouter' })
export class ModelRouter {
  constructor(@Inject(ModelService) private readonly modelService: ModelService) {}

  @Query({
    output: QueryModelsOutput,
  })
  queryModels() {
    return this.modelService.queryModels();
  }

  @Query({
    input: QueryModelByIdInput,
    output: QueryModelByIdOutput,
  })
  queryModelById(@Input() id: string) {
    return this.modelService.queryModelById(id);
  }

  @Query({
    input: QueryModelsByProviderInput,
    output: QueryModelsByProviderOutput,
  })
  queryModelsByProvider(@Input() providerId: string) {
    return this.modelService.queryModelsByProvider(providerId);
  }

  @Mutation({
    input: MutationCreateModelInput,
    output: MutationCreateModelOutput,
  })
  createModel(@Input() data: CreateModelInput) {
    return this.modelService.createModel(data);
  }

  @Mutation({
    input: MutationUpdateModelInput,
    output: MutationUpdateModelOutput,
  })
  updateModel(@Input() data: { id: string; name?: string; type?: ModelType }) {
    return this.modelService.updateModel(data.id, data);
  }

  @Mutation({
    input: MutationDeleteModelInput,
    output: MutationDeleteModelOutput,
  })
  deleteModel(@Input() id: string) {
    return this.modelService.deleteModel(id);
  }
}
