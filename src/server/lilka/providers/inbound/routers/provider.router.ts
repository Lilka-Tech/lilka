import { Inject } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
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
    private readonly logger: PinoLogger,
    @Inject(ProviderService) private readonly providerService: ProviderService,
    private readonly providerFormatter: ProviderFormatter,
  ) {}

  @Query({
    output: ProviderResponseDto.QueryProvidersResponse,
  })
  async queryProviders() {
    this.logger.info(`input={}`);
    try {
      const providers = await this.providerService.queryProviders();
      const result = this.providerFormatter.toProviderListResponse(providers);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryProviderByIdInput,
    output: ProviderResponseDto.QueryProviderByIdResponse,
  })
  async queryProviderById(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const provider = await this.providerService.queryProviderById(id);
      const result = provider ? this.providerFormatter.toProviderResponse(provider) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateProviderInput,
    output: ProviderResponseDto.MutationCreateProviderResponse,
  })
  async createProvider(@Input() data: CreateProviderInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const provider = await this.providerService.createProvider(data);
      const result = this.providerFormatter.toProviderResponse(provider);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateProviderInput,
    output: ProviderResponseDto.MutationUpdateProviderResponse,
  })
  async updateProvider(@Input() data: UpdateProviderInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const provider = await this.providerService.updateProvider(data);
      const result = provider ? this.providerFormatter.toProviderResponse(provider) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteProviderInput,
    output: ProviderResponseDto.MutationDeleteProviderResponse,
  })
  async deleteProvider(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const result = await this.providerService.deleteProvider(id);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    output: ProviderResponseDto.MutationSyncAllModelsResponse,
  })
  async syncAllModels() {
    this.logger.info(`input={}`);
    try {
      const result = await this.providerService.syncAllModels();
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
