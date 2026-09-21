import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { OAuthConnectionsRepository } from '@/server/lilka/oauth-connections/domain/repositories/oauth-connections.repository';
import { FREE_ACP_REGISTRY_IDS, isFreeModel, isFreeOAuthAccountProvider } from '@/server/lilka/providers/domain/services/free-provider-allowlist.config';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import { languageModelProviderUnavailableReason } from '@/server/shared/modules/ai/model-provider-capabilities';
import type { CognitiveEngineRef } from '@/server/shared/types/cognitive-policy';

/** A resolved member of the free pool, tagged so callers can build routes per operation. */
export type FreePoolEngine = {
  ref: CognitiveEngineRef;
  /** True when the engine is a plain LanguageModel usable for generation/coding. */
  supportsLanguageModel: boolean;
};

const FREE_ACP_REGISTRY_SET = new Set(FREE_ACP_REGISTRY_IDS.map((id) => id.toLowerCase()));

/**
 * Resolves, on demand, the ordered list of concrete free engines that back the
 * "Lilka Free" virtual model. Eligibility (requirement 5=b) combines the curated
 * allowlist with zero-price detection; availability requires real credentials,
 * a connected account, or an installed/healthy ACP agent. Ordering follows
 * availability (requirement 4=b): usable model engines first (in discovery
 * order), then healthy ACP agents. The umbrella provider is always excluded to
 * prevent recursive self-selection.
 *
 * Depends only on TypeORM repositories and the OAuth connections repository to
 * stay free of the Acps/Messages module cycle that reaches back into the
 * cognitive runtime.
 */
@Injectable()
export class FreeModelPoolService {
  constructor(
    @InjectPinoLogger(FreeModelPoolService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ModelEntity)
    private readonly models: Repository<ModelEntity>,
    @InjectRepository(AcpProviderEntity)
    private readonly acps: Repository<AcpProviderEntity>,
    private readonly oauthConnections: OAuthConnectionsRepository,
  ) {}

  /** All eligible free engines, ordered by availability. Empty when nothing is configured. */
  async resolvePool(): Promise<FreePoolEngine[]> {
    const [modelEngines, acpEngines] = await Promise.all([this.resolveModelEngines(), this.resolveAcpEngines()]);
    const pool = [...modelEngines, ...acpEngines];
    this.logger.debug(`Free pool resolved: ${modelEngines.length} model engine(s), ${acpEngines.length} ACP engine(s)`);
    return pool;
  }

  /** Convenience: only engines usable as a plain LanguageModel (generation/coding routes). */
  async resolveLanguageModelEngines(): Promise<CognitiveEngineRef[]> {
    return (await this.resolvePool()).filter((engine) => engine.supportsLanguageModel).map((engine) => engine.ref);
  }

  private async resolveModelEngines(): Promise<FreePoolEngine[]> {
    const [models, connections] = await Promise.all([this.models.find({ relations: { provider: true } }), this.oauthConnections.findAll()]);
    const connectedOAuthProviders = new Set(
      connections.filter((connection) => connection.status === 'connected').map((connection) => connection.providerName.toLowerCase()),
    );

    const engines: FreePoolEngine[] = [];
    for (const model of models) {
      if (!isFreeModel(model)) continue;
      if (!this.isProviderUsable(model, connectedOAuthProviders)) continue;
      // Copilot-style subscriptions cannot serve a plain LanguageModel; they are
      // reachable only through their ACP/external-loop integration. Keep them out
      // of the model pool so generation routes never pick an unusable engine.
      if (languageModelProviderUnavailableReason(model.provider?.name)) continue;
      engines.push({ ref: { kind: 'model', id: model.id }, supportsLanguageModel: true });
    }
    return engines;
  }

  private isProviderUsable(model: ModelEntity, connectedOAuthProviders: Set<string>): boolean {
    const provider = model.provider;
    if (!provider) return false;
    const name = provider.name?.toLowerCase() ?? '';
    if (isFreeOAuthAccountProvider(name)) return connectedOAuthProviders.has(name);
    if (ProviderClassifier.isLocal(name)) return true;
    if (ProviderClassifier.isUnauthenticated(name)) return true;
    return Boolean(provider.apiKey?.trim());
  }

  private async resolveAcpEngines(): Promise<FreePoolEngine[]> {
    const providers = await this.acps.find();
    return providers
      .filter((provider) => provider.lastTestStatus === 'ok')
      .filter((provider) => provider.registryId && FREE_ACP_REGISTRY_SET.has(provider.registryId.toLowerCase()))
      .map((provider) => ({ ref: { kind: 'acp' as const, id: provider.id }, supportsLanguageModel: false }));
  }
}
