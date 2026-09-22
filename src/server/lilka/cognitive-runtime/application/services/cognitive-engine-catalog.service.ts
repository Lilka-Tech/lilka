import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { DecisionModelRegistryService } from '@/server/lilka/cognitive-runtime/application/services/decision-model-registry.service';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { COGNITIVE_OPERATIONS, type CognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { languageModelProviderUnavailableReason } from '@/server/shared/modules/ai/model-provider-capabilities';
import { decisionProviderCapabilities } from '../../domain/contracts/decision-model.contract';
import {
  acpCognitiveCapabilities,
  type CognitiveEngineDescriptor,
  type CognitivePolicyDiagnostic,
  decisionCognitiveCapabilities,
  externalLoopIncompatibleOperations,
  modelCognitiveCapabilities,
  supportsCognitiveOperation,
} from '../../domain/services/cognitive-engine-capabilities';

@Injectable()
export class CognitiveEngineCatalogService {
  constructor(
    @InjectRepository(ModelEntity) private readonly models: Repository<ModelEntity>,
    @InjectRepository(AcpProviderEntity) private readonly acpProviders: Repository<AcpProviderEntity>,
    @InjectRepository(DecisionModelEntity) private readonly decisionModels: Repository<DecisionModelEntity>,
    private readonly decisionRegistry: DecisionModelRegistryService,
  ) {}

  async list(): Promise<CognitiveEngineDescriptor[]> {
    const [models, acps, decisions] = await Promise.all([
      this.models.find({ relations: { provider: true } }),
      this.acpProviders.find(),
      this.decisionModels.find(),
    ]);
    const decisionDescriptors = await Promise.all(decisions.map((model) => this.describeDecision(model)));
    return [
      ...models.map(
        (model): CognitiveEngineDescriptor => ({
          ref: { kind: 'model', id: model.id },
          name: model.name,
          capabilities: modelCognitiveCapabilities(model),
          unavailableReason: model.provider ? languageModelProviderUnavailableReason(model.provider.name) : 'model_provider_missing',
        }),
      ),
      ...decisionDescriptors,
      ...acps.map(
        (acp): CognitiveEngineDescriptor => ({
          ref: { kind: 'acp', id: acp.id },
          name: acp.name,
          capabilities: acpCognitiveCapabilities(),
          ...(!acp.command.trim() ? { unavailableReason: 'acp_command_missing' } : {}),
        }),
      ),
    ];
  }

  async inspect(policy: CognitivePolicy): Promise<CognitivePolicyDiagnostic[]> {
    const descriptors = new Map((await this.list()).map((engine) => [`${engine.ref.kind}:${engine.ref.id}`, engine]));
    const denied = new Set(policy.deniedEngines.map((engine) => `${engine.kind}:${engine.id}`));
    const diagnostics: CognitivePolicyDiagnostic[] = [];
    for (const operation of externalLoopIncompatibleOperations(policy)) {
      diagnostics.push({
        operation,
        code: 'COGNITIVE_OPERATION_UNSUPPORTED',
        message: `ACP controls its own loop and cannot apply an independent ${operation} route`,
      });
    }
    for (const operation of COGNITIVE_OPERATIONS) {
      const route = policy.routes[operation];
      if (!route?.engines.length) {
        if (operation === 'loop') diagnostics.push({ operation, code: 'COGNITIVE_OPERATION_UNSUPPORTED', message: 'Operation loop has no configured engine' });
        continue;
      }
      for (const engine of route.engines) {
        const key = `${engine.kind}:${engine.id}`;
        const descriptor = descriptors.get(key);
        const requiredKind = 'choice';
        if (denied.has(key)) {
          diagnostics.push({ operation, engine, code: 'COGNITIVE_ENGINE_DENIED', message: `Engine ${key} is denied for operation ${operation}` });
        } else if (!descriptor) {
          diagnostics.push({ operation, engine, code: 'COGNITIVE_ENGINE_NOT_FOUND', message: `Engine ${key} configured for ${operation} was not found` });
        } else if (descriptor.unavailableReason) {
          diagnostics.push({
            operation,
            engine,
            code: 'COGNITIVE_ENGINE_UNAVAILABLE',
            message: `Engine ${key} configured for ${operation} is unavailable: ${descriptor.unavailableReason}`,
          });
        } else if (engine.kind === 'decision' && descriptor.questionKinds && !descriptor.questionKinds.includes(requiredKind)) {
          diagnostics.push({
            operation,
            engine,
            code: 'COGNITIVE_CAPABILITY_UNSUPPORTED',
            message: `${operation}: decision_question_kind_unsupported:${requiredKind}`,
          });
        } else if (!supportsCognitiveOperation(descriptor, operation, policy.controller)) {
          diagnostics.push({
            operation,
            engine,
            code: 'COGNITIVE_CAPABILITY_UNSUPPORTED',
            message: `Engine ${key} cannot perform ${operation} with ${policy.controller} control`,
          });
        } else if (route.minConfidence !== undefined && !descriptor.capabilities.includes('confidence')) {
          diagnostics.push({
            operation,
            engine,
            code: 'COGNITIVE_CONFIDENCE_UNSUPPORTED',
            message: `Engine ${key} does not provide confidence required by ${operation}`,
          });
        }
      }
    }
    return diagnostics;
  }

  private async describeDecision(model: DecisionModelEntity): Promise<CognitiveEngineDescriptor> {
    const descriptor: CognitiveEngineDescriptor = { ref: { kind: 'decision', id: model.id }, name: model.name, capabilities: [] };
    try {
      const resolved = await this.decisionRegistry.resolve(model.id);
      if (!resolved) return { ...descriptor, unavailableReason: 'decision_adapter_unavailable' };
      const adapter = resolved.adapter;
      const contract = decisionProviderCapabilities(adapter);
      descriptor.questionKinds = contract.questionKinds;
      descriptor.capabilities = decisionCognitiveCapabilities({
        confidence: adapter.capabilities?.().confidence.supported === true,
        speculativeFanOut: model.supportsSpeculativeFanOut !== false && adapter.supportsSpeculativeFanOut(),
      });
      if (model.backendKind === DecisionBackendKind.JEV && !(resolved.apiKey ?? process.env.TYPESAFE_API_KEY)?.trim())
        descriptor.unavailableReason = 'Add your TypeSafe API key in Console → Providers (typesafe), or set TYPESAFE_API_KEY on the server.';
      descriptor.decisionContract = {
        protocolVersion: contract.protocolVersion,
        questionKinds: contract.questionKinds,
        maxBatchSize: contract.maxBatchSize,
        contextLimit: contract.maxContextTokens == null ? { status: 'unknown', tokens: null } : { status: 'known', tokens: contract.maxContextTokens },
        confidence: { supported: contract.confidence.supported, semantics: contract.confidence.semantics ?? 'unspecified' },
        availability: descriptor.unavailableReason ? 'unavailable' : 'available',
      };
      return descriptor;
    } catch {
      return { ...descriptor, unavailableReason: 'decision_adapter_unavailable' };
    }
  }
}
