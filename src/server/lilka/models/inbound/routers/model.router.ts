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
import { ModelFormatter } from '../formatters/model.formatter';

@Router({ alias: 'modelRouter' })
export class ModelRouter {
  constructor(
    @Inject(ModelService) private readonly modelService: ModelService,
    private readonly modelFormatter: ModelFormatter,
  ) {}

  @Query({
    output: QueryModelsOutput,
  })
  async queryModels() {
    const models = await this.modelService.queryModels();
    return this.modelFormatter.toDtoList(models);
  }

  @Query({
    input: QueryModelByIdInput,
    output: QueryModelByIdOutput,
  })
  async queryModelById(@Input() id: string) {
    const model = await this.modelService.queryModelById(id);
    return model ? this.modelFormatter.toDto(model) : null;
  }

  @Query({
    input: QueryModelsByProviderInput,
    output: QueryModelsByProviderOutput,
  })
  async queryModelsByProvider(@Input() providerId: string) {
    const models = await this.modelService.queryModelsByProvider(providerId);
    return this.modelFormatter.toDtoList(models);
  }

  @Mutation({
    input: MutationCreateModelInput,
    output: MutationCreateModelOutput,
  })
  async createModel(@Input() data: CreateModelInput) {
    const model = await this.modelService.createModel(data);
    return this.modelFormatter.toDto(model);
  }

  @Mutation({
    input: MutationUpdateModelInput,
    output: MutationUpdateModelOutput,
  })
  async updateModel(@Input() data: { id: string; name?: string; type?: ModelType }) {
    const model = await this.modelService.updateModel(data.id, data);
    return model ? this.modelFormatter.toDto(model) : null;
  }

  @Mutation({
    input: MutationDeleteModelInput,
    output: MutationDeleteModelOutput,
  })
  deleteModel(@Input() id: string) {
    return this.modelService.deleteModel(id);
  }
}
