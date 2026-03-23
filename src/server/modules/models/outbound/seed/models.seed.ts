import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ProviderName } from '@/server/common/enums/provider-name.enum';
import { HttpPort } from '@/server/common/helpers/ports/http.port';
import { ModelService } from '@/server/modules/models/domain/services/model.service';

@Injectable()
export class ModelsSeed {
  constructor(
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
    private readonly modelsService: ModelService,
  ) {}

  async seedModels(providerId: string): Promise<void> {
    try {
      this.logger.info('Fetching models from OpenCode Zen API...');

      const response = await this.httpPort.get<{ data?: OpenCodeZenModel[] }>({
        url: `${OPENCODE_ZEN_CONFIG.baseUrl}/models`,
        timeout: 10000,
      });

      if (response.statusCode !== 200 || !response.body.data?.length) {
        this.logger.warn('No models found or failed to fetch from OpenCode Zen API.');
        return;
      }

      const models = response.body.data;
      this.logger.info(`Found ${models.length} models, seeding...`);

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
        `Successfully seeded ${models.length} models for '${OPENCODE_ZEN_CONFIG.name}'.`,
      );
    } catch (error) {
      this.logger.error({ error }, 'Failed to fetch models from OpenCode Zen API.');
    }
  }
}

const OPENCODE_ZEN_CONFIG = {
  name: ProviderName.OPENCODE,
  baseUrl: 'https://opencode.ai/zen/v1',
} as const;

interface OpenCodeZenModel {
  id: string;
  owned_by: string;
  object: string;
  created: number;
}
