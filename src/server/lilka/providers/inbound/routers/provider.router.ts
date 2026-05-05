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
import { CreateProviderUseCase } from '../../domain/use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from '../../domain/use-cases/delete-provider.use-case';
import { QueryProviderByIdUseCase } from '../../domain/use-cases/query-provider-by-id.use-case';
import { QueryProvidersUseCase } from '../../domain/use-cases/query-providers.use-case';
import { SyncAllModelsUseCase } from '../../domain/use-cases/sync-all-models.use-case';
import { UpdateProviderUseCase } from '../../domain/use-cases/update-provider.use-case';
import { ProviderFormatter } from '../formatters/provider.formatter';
import { ProviderResponseDto } from '../response-dtos/provider.response-dto';

@Router({ alias: 'providerRouter' })
export class ProviderRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providerFormatter: ProviderFormatter,
    private readonly createProviderUseCase: CreateProviderUseCase,
    private readonly deleteProviderUseCase: DeleteProviderUseCase,
    private readonly queryProviderByIdUseCase: QueryProviderByIdUseCase,
    private readonly queryProvidersUseCase: QueryProvidersUseCase,
    private readonly syncAllModelsUseCase: SyncAllModelsUseCase,
    private readonly updateProviderUseCase: UpdateProviderUseCase,
  ) {}

  @Query({
    output: ProviderResponseDto.QueryProvidersResponse,
  })
  async queryProviders() {
    this.logger.info(`input={}`);
    try {
      const providers = await this.queryProvidersUseCase.execute();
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
      const provider = await this.queryProviderByIdUseCase.execute(id);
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
      const provider = await this.createProviderUseCase.execute(data);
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
      const provider = await this.updateProviderUseCase.execute(data);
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
      const result = await this.deleteProviderUseCase.execute(id);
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
      const result = await this.syncAllModelsUseCase.execute();
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
