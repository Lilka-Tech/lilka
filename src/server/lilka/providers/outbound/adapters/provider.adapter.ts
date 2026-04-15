import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { ProviderServiceContract } from '../../domain/contracts/provider-service.contract';
import type { ProviderEntity } from '../../domain/entities/provider.entity';
import {
  type ProviderCreateData,
  ProviderService,
  type ProviderUpdateData,
} from '../../domain/services/provider.service';

@Injectable()
export class ProviderAdapter extends ProviderServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providerService: ProviderService,
  ) {
    super();
    this.logger.setContext(ProviderAdapter.name);
  }

  async queryProviders(): Promise<Result<ProviderEntity[]>> {
    this.logger.info('Querying all providers via adapter');
    return ResultHelper.wrap(this.providerService.queryProviders());
  }

  async queryProviderById(id: string): Promise<Result<ProviderEntity>> {
    this.logger.info(`Querying provider ${id} via adapter`);
    const provider = await this.providerService.queryProviderById(id);
    if (!provider) {
      return ResultHelper.fail(new Error(`Provider ${id} not found`));
    }
    return ResultHelper.ok(provider);
  }

  async createProvider(data: ProviderCreateData): Promise<Result<ProviderEntity>> {
    this.logger.info(`Creating provider ${data.name} via adapter`);
    return ResultHelper.wrap(this.providerService.createProvider(data));
  }

  async updateProvider(data: ProviderUpdateData): Promise<Result<ProviderEntity>> {
    this.logger.info(`Updating provider ${data.id} via adapter`);
    const updated = await this.providerService.updateProvider(data);
    if (!updated) {
      return ResultHelper.fail(new Error(`Provider ${data.id} not found for update`));
    }
    return ResultHelper.ok(updated);
  }

  async deleteProvider(id: string): Promise<Result<void>> {
    this.logger.info(`Deleting provider ${id} via adapter`);
    return ResultHelper.wrap(this.providerService.deleteProvider(id));
  }

  async syncAllModels(): Promise<
    Result<{ synced: number; failed: Array<{ provider: string; error: string }> }>
  > {
    this.logger.info('Syncing all provider models via adapter');
    return ResultHelper.wrap(this.providerService.syncAllModels());
  }
}
