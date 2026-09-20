import 'reflect-metadata';
import { PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { CognitiveModelRouterService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service';
import { ModelDecisionAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/model-decision.adapter';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';

/** Real SDK/provider connection and isolated SQL configuration; no inference or repository substitutes. */
export async function createRealLmStudioHarness() {
  const modelName = process.env.LILKA_COGNITIVE_LMSTUDIO_MODEL?.trim();
  if (!modelName) throw new Error('LILKA_COGNITIVE_LMSTUDIO_MODEL must name an explicitly loaded local model');
  const baseUrl = process.env.LILKA_COGNITIVE_LMSTUDIO_URL?.trim() || 'http://127.0.0.1:1234/v1';
  const url = new URL(baseUrl);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Real LM Studio probes require a loopback URL');
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/models`, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`LM Studio model discovery failed: HTTP ${response.status}`);
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== 'object' ||
    !('data' in body) ||
    !Array.isArray(body.data) ||
    !body.data.some((model: unknown) => model && typeof model === 'object' && 'id' in model && model.id === modelName)
  ) {
    throw new Error(`LM Studio does not expose the configured model ${modelName}`);
  }
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [ProviderEntity, ModelEntity], synchronize: true }).initialize();
  try {
    const provider = await db
      .getRepository(ProviderEntity)
      .save({ name: ProviderName.LMSTUDIO, baseUrl, apiKey: '', authFields: [], configurationRequired: false });
    const model = await db.getRepository(ModelEntity).save({
      provider,
      name: modelName,
      supportsTools: true,
      supportsStreaming: true,
      contextWindow: 16_384,
      inputModalities: ['text'],
      outputModalities: ['text'],
    });
    const ai = new AiPort(new PinoLogger({ pinoHttp: { level: 'silent' } }), new CustomOpenAiCompatibleProviderFactory());
    return {
      db,
      modelName,
      model,
      ai,
      decision: new ModelDecisionAdapter(ai, model),
      router: new CognitiveModelRouterService(db.getRepository(ModelEntity), ai),
      close: () => db.destroy(),
    };
  } catch (error) {
    await db.destroy();
    throw error;
  }
}
