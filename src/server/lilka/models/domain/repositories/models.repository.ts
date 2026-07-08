import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { EntityManager, In, Repository } from 'typeorm';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { ModelEntity } from '../entities/model.entity';

export type ModelCreatePayload = {
  providerId: string;
  name: string;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
  contextWindow?: number;
  pricePerMTokensIn?: number;
  pricePerMTokensOut?: number;
};

export type ModelUpdatePayload = {
  name?: string;
  pricePerMTokensIn?: number | null;
  pricePerMTokensOut?: number | null;
  contextWindow?: number;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
};

export type ModelCapabilityData = {
  openRouterId: string;
  inputModalities: string[];
  outputModalities: string[];
  pricePerMTokensIn?: number;
  pricePerMTokensOut?: number;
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
  deleteByIds(ids: string[]): Promise<void>;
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
}
