import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ProviderName } from '@/server/common/enums/provider-name.enum';
import { HttpPort } from '@/server/common/helpers/ports/http.port';
import { ModelService } from '@/server/modules/models/domain/services/model.service';
import { ProviderModel } from './types/provider-model.type';

@Injectable()
export class ModelsSeed {
  constructor(
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
    private readonly modelsService: ModelService,
  ) {}

  async seedModels(
    providerId: string,
    providerConfig: { name: ProviderName; baseUrl: string },
  ): Promise<void> {
    try {
      this.logger.info(`Fetching models from ${providerConfig.name} API...`);

      const response = await this.httpPort.get<{ data?: ProviderModel[] }>({
        url: `${providerConfig.baseUrl}/models`,
        timeout: 10000,
      });

      if (response.statusCode !== 200 || !response.body.data?.length) {
        this.logger.warn(`No models found or failed to fetch from ${providerConfig.name} API.`);
        return;
      }

      const models = response.body.data;
      this.logger.info(`Found ${models.length} models for ${providerConfig.name}, seeding...`);

      for (const model of models) {
        await this.modelsService.createModel({
          providerId,
          name: model.id,
          supportsTools: true,
          supportsStreaming: true,
        });

        this.logger.debug(`Created model: ${model.id}`);
      }

      this.logger.info(
        `Successfully seeded ${models.length} models for '${providerConfig.name}'.`,
      );
    } catch (error) {
      this.logger.error({ error }, `Failed to fetch models from ${providerConfig.name} API.`);
    }
  }
}