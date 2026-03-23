import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateProviderInput,
  MutationCreateProvider,
  MutationDeleteProvider,
  MutationUpdateProvider,
  QueryProviderById,
  QueryProviders,
  type UpdateProviderInput,
} from '@/server/modules/providers/inbound/dtos/provider.dtos';
import { ProviderService } from '../../domain/services/provider.service';

@Router()
export class ProviderRouter {
  constructor(private readonly providerService: ProviderService) {}

  @Query({
    output: QueryProviders.output,
  })
  queryProviders() {
    return this.providerService.queryProviders();
  }

  @Query({
    input: QueryProviderById.input,
    output: QueryProviderById.output,
  })
  queryProviderById(@Input() id: string) {
    return this.providerService.queryProviderById(id);
  }

  @Mutation({
    input: MutationCreateProvider.input,
    output: MutationCreateProvider.output,
  })
  createProvider(@Input() data: CreateProviderInput) {
    return this.providerService.createProvider(data);
  }

  @Mutation({
    input: MutationUpdateProvider.input,
    output: MutationUpdateProvider.output,
  })
  updateProvider(@Input() data: UpdateProviderInput) {
    return this.providerService.updateProvider(data);
  }

  @Mutation({
    input: MutationDeleteProvider.input,
    output: MutationDeleteProvider.output,
  })
  deleteProvider(@Input() id: string) {
    return this.providerService.deleteProvider(id);
  }
}
