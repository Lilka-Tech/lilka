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

  async seedModels(
    providerId: string,
    providerConfig: { name: ProviderName | string; baseUrl: string },
    apiKey?: string,
  ): Promise<void> {
    try {
      this.logger.info(`Fetching models from ${providerConfig.name} API...`);

      const headers: Record<string, string> = {};

      if (apiKey) {
        if (providerConfig.name === ProviderName.ANTHROPIC) {
          headers['x-api-key'] = apiKey;
          headers['anthropic-version'] = '2023-06-01';
        } else {
          headers.Authorization = `Bearer ${apiKey}`;
        }
      }

      let url = `${providerConfig.baseUrl}/models`;

      // Google API requires key in URL typically, or via specialized endpoint
      if (providerConfig.name === ProviderName.GOOGLE && apiKey) {
        url = `${providerConfig.baseUrl}/models?key=${apiKey}`;
      }

      const response = await this.httpPort.get<any>({
        url,
        headers,
        timeout: 10000,
      });

      if (response.statusCode !== 200) {
        this.logger.warn(
          `Failed to fetch from ${providerConfig.name} API. Status: ${response.statusCode}`,
        );
        return;
      }

      let models: { id: string }[] = [];

      // Extract models based on provider specific response formats
      if (providerConfig.name === ProviderName.ANTHROPIC) {
        // Anthropic currently returns a `{ data: [...] }` with type="model" for their models endpoint.
        // If it doesn't have an endpoint, we might have to fallback, but let's assume `data`.
        models = response.body.data || response.body.models || [];
      } else if (providerConfig.name === ProviderName.GOOGLE) {
        models = response.body.models || [];
        // Google models usually have `name` like `models/gemini-pro`, we'll map to `id`
        models = models.map((m: any) => ({ id: m.name.replace('models/', '') }));
      } else if (providerConfig.name === ProviderName.COHERE) {
        models = response.body.models || [];
        models = models.map((m: any) => ({ id: m.name }));
      } else {
        // Default OpenAI compatible format { data: [{id: string}] }
        models = response.body.data || [];
      }

      if (!models.length) {
        this.logger.warn(`No models found from ${providerConfig.name} API response.`);
        return;
      }

      this.logger.info(`Found ${models.length} models for ${providerConfig.name}, seeding...`);

      for (const model of models) {
        if (!model.id) continue;

        await this.modelsService.createModel({
          providerId,
          name: model.id,
          supportsTools: true,
          supportsStreaming: true,
        });

        this.logger.debug(`Created model: ${model.id}`);
      }

      this.logger.info(`Successfully seeded ${models.length} models for '${providerConfig.name}'.`);
    } catch (error) {
      this.logger.error({ error }, `Failed to fetch models from ${providerConfig.name} API.`);
    }
  }
}
