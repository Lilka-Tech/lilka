import type { CustomModelRouterConfig } from '@/server/shared/types/custom-model-router';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { ModelEntity } from '../entities/model.entity';
import type { ModelInteractionKind } from '../services/model-kind-classifier';

export type ModelCreatePayload = {
  executionSequence?: ExecutionBackendEntry[] | null;
  routerConfig?: CustomModelRouterConfig | null;
  providerId: string;
  name: string;
  interactionKind?: ModelInteractionKind;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
  contextWindow?: number;
  pricePerMTokensIn?: number;
  pricePerMTokensOut?: number;
  pricePerMTokensCachedIn?: number;
  inputModalities?: string[];
  outputModalities?: string[];
  capabilitiesManualOverride?: boolean;
  pipelineTag?: string | null;
  openRouterId?: string;
};

export type ModelUpdatePayload = {
  executionSequence?: ExecutionBackendEntry[] | null;
  routerConfig?: CustomModelRouterConfig | null;
  name?: string;
  interactionKind?: ModelInteractionKind;
  pricePerMTokensIn?: number | null;
  pricePerMTokensOut?: number | null;
  pricePerMTokensCachedIn?: number | null;
  contextWindow?: number;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
  inputModalities?: string[];
  outputModalities?: string[];
  capabilitiesManualOverride?: boolean;
  pipelineTag?: string | null;
  openRouterId?: string;
};

export type ModelCapabilityData = {
  openRouterId?: string;
  inputModalities?: string[];
  outputModalities?: string[];
  pipelineTag?: string | null;
  pricePerMTokensIn?: number;
  pricePerMTokensOut?: number;
  pricePerMTokensCachedIn?: number;
  // Seed/capability enrichment may force the interaction kind (e.g. Jev -> choice, Whisper -> transcription, embeddings -> embedding, media -> media).
  interactionKind?: ModelInteractionKind;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
};

export type AccountModelSyncData = {
  id: string;
  contextWindow?: number | null;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
};

export type ModelTransactionalRepository = {
  findByProvider(providerId: string): Promise<ModelEntity[]>;
  createAndSave(data: ModelCreatePayload): Promise<ModelEntity>;
  deleteByIds(ids: string[]): Promise<number>;
};

export abstract class ModelsRepository {
  abstract findAll(): Promise<ModelEntity[]>;
  abstract findById(id: string): Promise<ModelEntity | null>;
  abstract findByProvider(providerId: string): Promise<ModelEntity[]>;
  abstract findByIds(ids: string[]): Promise<ModelEntity[]>;
  abstract create(data: ModelCreatePayload): Promise<ModelEntity>;
  abstract update(id: string, data: ModelUpdatePayload): Promise<void>;
  abstract delete(id: string): Promise<void>;
  abstract updateCapabilities(id: string, data: ModelCapabilityData): Promise<void>;
  abstract runInTransaction<T>(fn: (txRepo: ModelTransactionalRepository) => Promise<T>): Promise<T>;
  abstract findByNameWithProvider(name: string): Promise<ModelEntity | null>;
  abstract syncAccountProviderModels(providerName: string, baseUrl: string, models: AccountModelSyncData[]): Promise<void>;
  abstract clearPricingByProvider(providerId: string): Promise<void>;
}
