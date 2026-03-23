import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ModelType } from '@/server/common/enums/model-type.enum';
import {
  type CreateModelInput,
  MutationCreateModel,
  MutationDeleteModel,
  MutationUpdateModel,
  QueryModelById,
  QueryModels,
  QueryModelsByProvider,
} from '@/server/modules/models/inbound/dtos/model.dtos';
import { ModelService } from '../../domain/services/model.service';

@Router()
export class ModelRouter {
  constructor(private readonly modelService: ModelService) {}

  @Query({
    output: QueryModels.output,
  })
  queryModels() {
    return this.modelService.queryModels();
  }

  @Query({
    input: QueryModelById.input,
    output: QueryModelById.output,
  })
  queryModelById(@Input() id: string) {
    return this.modelService.queryModelById(id);
  }

  @Query({
    input: QueryModelsByProvider.input,
    output: QueryModelsByProvider.output,
  })
  queryModelsByProvider(@Input() providerId: string) {
    return this.modelService.queryModelsByProvider(providerId);
  }

  @Mutation({
    input: MutationCreateModel.input,
    output: MutationCreateModel.output,
  })
  createModel(@Input() data: CreateModelInput) {
    return this.modelService.createModel(data);
  }

  @Mutation({
    input: MutationUpdateModel.input,
    output: MutationUpdateModel.output,
  })
  updateModel(@Input() data: { id: string; name?: string; type?: ModelType }) {
    return this.modelService.updateModel(data.id, data);
  }

  @Mutation({
    input: MutationDeleteModel.input,
    output: MutationDeleteModel.output,
  })
  deleteModel(@Input() id: string) {
    return this.modelService.deleteModel(id);
  }
}
