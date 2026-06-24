import { Injectable } from '@nestjs/common';
import { generateText } from 'ai';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { QueryModelsByIdsUseCase } from '../models/domain/use-cases/query-models-by-ids.use-case';

@Injectable()
export class PlaygroundService {
  constructor(
    private readonly aiPort: AiPort,
    private readonly queryModelsByIds: QueryModelsByIdsUseCase,
  ) {}

  async execute(input: { modelIds: string[]; prompt: string; systemPrompt?: string; temperature?: number; maxTokens?: number }) {
    const models = await this.queryModelsByIds.execute(input.modelIds);
    if (models.length === 0) {
      throw new Error('No valid models found');
    }

    const results = await Promise.all(
      models.map(async (modelEntity) => {
        try {
          // Prepare model configuration required by AiPort
          const modelConfig = {
            id: modelEntity.id,
            name: modelEntity.name,
            provider: {
              name: modelEntity.provider.name,
              baseUrl: modelEntity.provider.baseUrl,
              apiKey: modelEntity.provider.apiKey,
              authFields: modelEntity.provider.authFields,
            },
          };

          const aiModel = await this.aiPort.getModelInstanceAsync(modelConfig as any);

          const startTime = Date.now();
          const { text, usage } = await generateText({
            model: aiModel,
            prompt: input.prompt,
            system: input.systemPrompt,
            temperature: input.temperature ?? 0.7,
            maxOutputTokens: input.maxTokens ?? 1000,
          });
          const latencyMs = Date.now() - startTime;

          let costEstimation: number | null = null;
          if (modelEntity.pricePerMTokensIn != null && modelEntity.pricePerMTokensOut != null && usage) {
            const costIn = ((usage as any).promptTokens / 1_000_000) * modelEntity.pricePerMTokensIn;
            const costOut = ((usage as any).completionTokens / 1_000_000) * modelEntity.pricePerMTokensOut;
            costEstimation = costIn + costOut;
          }

          return {
            modelId: modelEntity.id,
            success: true,
            text,
            latencyMs,
            tokens: {
              prompt: (usage as any)?.promptTokens ?? 0,
              completion: (usage as any)?.completionTokens ?? 0,
              total: usage?.totalTokens ?? 0,
            },
            costEstimation,
          };
        } catch (error: any) {
          return {
            modelId: modelEntity.id,
            success: false,
            error: error.message || 'Unknown error',
          };
        }
      }),
    );

    return results;
  }
}
