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

@Router({ alias: 'providerRouter' })
export class ProviderRouter {
  constructor(@Inject(ProviderService) private readonly providerService: ProviderService) {}

  @Query({
    output: QueryProvidersOutput,
  })
  queryProviders() {
    return this.providerService.queryProviders();
  }

  @Query({
    input: QueryProviderByIdInput,
    output: QueryProviderByIdOutput,
  })
  queryProviderById(@Input() id: string) {
    return this.providerService.queryProviderById(id);
  }

  @Mutation({
    input: MutationCreateProviderInput,
    output: MutationCreateProviderOutput,
  })
  createProvider(@Input() data: CreateProviderInput) {
    return this.providerService.createProvider(data);
  }

  @Mutation({
    input: MutationUpdateProviderInput,
    output: MutationUpdateProviderOutput,
  })
  updateProvider(@Input() data: UpdateProviderInput) {
    return this.providerService.updateProvider(data);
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
