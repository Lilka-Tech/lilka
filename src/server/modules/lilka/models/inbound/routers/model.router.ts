import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ModelType } from '@/server/shared/common/enums/model-type.enum';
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
} from '@/server/modules/lilka/models/inbound/dtos/model.dtos';
import { ModelService } from '../../domain/services/model.service';

@Router()
export class ModelRouter {
  constructor(private readonly modelService: ModelService) {}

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
