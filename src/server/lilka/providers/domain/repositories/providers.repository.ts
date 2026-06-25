import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { type ProviderAuthField, ProviderEntity } from '../entities/provider.entity';
import { sanitizeProviderForLog } from '../services/provider-log-sanitizer.service';

export type ProviderCreateData = {
  name: ProviderEntity['name'];
  baseUrl: string;
  apiKey?: string;
  authFields?: ProviderAuthField[];
};

export type ProviderUpdateData = Partial<ProviderCreateData> & { id: string };
export type ProviderUpdatePayload = Partial<ProviderCreateData>;

export abstract class ProvidersRepository {
  abstract findAll(): Promise<ProviderEntity[]>;
  abstract findById(id: string): Promise<ProviderEntity | null>;
  abstract create(data: ProviderCreateData): Promise<ProviderEntity>;
  abstract update(id: string, data: ProviderUpdatePayload): Promise<void>;
  abstract delete(id: string): Promise<void>;
}
