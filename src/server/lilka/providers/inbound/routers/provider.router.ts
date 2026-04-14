import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  type CreateProviderInput,
  MutationCreateProviderInput,
  MutationCreateProviderOutput,
  MutationDeleteProviderInput,
  MutationDeleteProviderOutput,
  MutationUpdateProviderInput,
  MutationUpdateProviderOutput,
  QueryProviderByIdInput,
  QueryProviderByIdOutput,
  QueryProvidersOutput,
  type UpdateProviderInput,
} from '@/server/lilka/providers/domain/dtos/provider.dto';
import { ProviderService } from '../../domain/services/provider.service';
import { ProviderFormatter } from '../formatters/provider.formatter';

@Router({ alias: 'providerRouter' })
export class ProviderRouter {
  constructor(
    @Inject(ProviderService) private readonly providerService: ProviderService,
    private readonly providerFormatter: ProviderFormatter,
  ) {}

  @Query({
    output: QueryProvidersOutput,
  })
  async queryProviders() {
    const providers = await this.providerService.queryProviders();
    return this.providerFormatter.toDtoList(providers);
  }

  @Query({
    input: QueryProviderByIdInput,
    output: QueryProviderByIdOutput,
  })
  async queryProviderById(@Input() id: string) {
    const provider = await this.providerService.queryProviderById(id);
    return provider ? this.providerFormatter.toDto(provider) : null;
  }

  @Mutation({
    input: MutationCreateProviderInput,
    output: MutationCreateProviderOutput,
  })
  async createProvider(@Input() data: CreateProviderInput) {
    const provider = await this.providerService.createProvider(data);
    return this.providerFormatter.toDto(provider);
  }

  @Mutation({
    input: MutationUpdateProviderInput,
    output: MutationUpdateProviderOutput,
  })
  async updateProvider(@Input() data: UpdateProviderInput) {
    const provider = await this.providerService.updateProvider(data);
    return provider ? this.providerFormatter.toDto(provider) : null;
  }

  @Mutation({
    input: MutationDeleteProviderInput,
    output: MutationDeleteProviderOutput,
  })
  deleteProvider(@Input() id: string) {
    return this.providerService.deleteProvider(id);
  }

  @Mutation({
    output: z.object({
      synced: z.number(),
      failed: z.array(z.object({ provider: z.string(), error: z.string() })),
    }),
  })
  syncAllModels() {
    return this.providerService.syncAllModels();
  }
}
