import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateProviderInput,
  MutationCreateProviderInput,
  MutationDeleteProviderInput,
  MutationUpdateProviderInput,
  QueryProviderByIdInput,
  type UpdateProviderInput,
} from '@/server/lilka/providers/domain/dtos/provider.dto';
import { ProviderService } from '../../domain/services/provider.service';
import { ProviderFormatter } from '../formatters/provider.formatter';
import { ProviderResponseDto } from '../response-dtos/provider.response-dto';

@Router({ alias: 'providerRouter' })
export class ProviderRouter {
  constructor(
    @Inject(ProviderService) private readonly providerService: ProviderService,
    private readonly providerFormatter: ProviderFormatter,
  ) {}

  @Query({
    output: ProviderResponseDto.QueryProvidersResponse,
  })
  async queryProviders() {
    const providers = await this.providerService.queryProviders();
    return this.providerFormatter.toProviderListResponse(providers);
  }

  @Query({
    input: QueryProviderByIdInput,
    output: ProviderResponseDto.QueryProviderByIdResponse,
  })
  async queryProviderById(@Input() id: string) {
    const provider = await this.providerService.queryProviderById(id);
    return provider ? this.providerFormatter.toProviderResponse(provider) : null;
  }

  @Mutation({
    input: MutationCreateProviderInput,
    output: ProviderResponseDto.MutationCreateProviderResponse,
  })
  async createProvider(@Input() data: CreateProviderInput) {
    const provider = await this.providerService.createProvider(data);
    return this.providerFormatter.toProviderResponse(provider);
  }

  @Mutation({
    input: MutationUpdateProviderInput,
    output: ProviderResponseDto.MutationUpdateProviderResponse,
  })
  async updateProvider(@Input() data: UpdateProviderInput) {
    const provider = await this.providerService.updateProvider(data);
    return provider ? this.providerFormatter.toProviderResponse(provider) : null;
  }

  @Mutation({
    input: MutationDeleteProviderInput,
    output: ProviderResponseDto.MutationDeleteProviderResponse,
  })
  deleteProvider(@Input() id: string) {
    return this.providerService.deleteProvider(id);
  }

  @Mutation({
    output: ProviderResponseDto.MutationSyncAllModelsResponse,
  })
  syncAllModels() {
    return this.providerService.syncAllModels();
  }
}
