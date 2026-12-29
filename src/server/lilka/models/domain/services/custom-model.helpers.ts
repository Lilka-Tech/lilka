import { BadRequestException } from '@nestjs/common';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { ModelEntity } from '../entities/model.entity';

export const CUSTOM_MODELS_PROVIDER = 'custom-models';

/** Resolve a selected credential without changing the shared catalog provider. */
export function modelWithCredential(model: ModelEntity, credentialId?: string): ModelEntity {
  if (!credentialId) {
    if (
      model.provider.credentials?.length &&
      !model.provider.apiKey?.trim() &&
      !model.provider.authFields?.some((field) => field.value) &&
      !ProviderClassifier.isLocal(model.provider.name)
    ) {
      return {
        ...model,
        provider: { ...model.provider, configurationRequired: true },
      };
    }
    return model;
  }
  if (model.provider.name === 'openai-account') {
    return {
      ...model,
      credentialId,
    };
  }
  if (
    model.interactionKind === 'choice' ||
    ['github-copilot-account', 'ollama', ProviderName.LOCAL_ONNX, ProviderName.WHISPER_LOCAL, 'lilka-free', CUSTOM_MODELS_PROVIDER].includes(
      model.provider.name,
    )
  ) {
    throw new BadRequestException('Este modelo usa uma conexão própria e não aceita seleção de chave de API.');
  }
  const credential = model.provider.credentials?.find((item) => item.id === credentialId);
  if (!credential) throw new BadRequestException(`A chave selecionada para ${model.name} não existe neste provedor.`);
  return {
    ...model,
    credentialId,
    provider: {
      ...model.provider,
      apiKey: credential.apiKey,
      authFields: [],
      configurationRequired: !credential.apiKey.trim(),
    },
  };
}

export function assertCustomModelTarget(model: ModelEntity): void {
  if (
    model.routerConfig != null ||
    model.executionSequence != null ||
    [CUSTOM_MODELS_PROVIDER, 'lilka-free'].includes(model.provider.name) ||
    model.interactionKind !== 'generative'
  ) {
    throw new BadRequestException(
      'Selecione um modelo generativo concreto. Modelos personalizados, Lilka Free, Decisions, Embeddings e Transcrição não podem ser etapas.',
    );
  }
}
