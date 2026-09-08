import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import type { AppearanceIconEntity } from '../entities/appearance-icon.entity';
import { AppearanceIconRepository } from '../repositories/appearance-icon.repository';

export type SaveAppearanceIconInput = {
  id?: UUID | null;
  marketplaceId?: string | null;
  activate?: boolean;
  name: string;
  description?: string | null;
  definition: Record<string, unknown>;
  assets: Record<string, string>;
  fallback?: Record<string, unknown> | null;
};

@Injectable()
export class SaveAppearanceIconUseCase {
  constructor(
    private readonly iconRepository: AppearanceIconRepository,
    @InjectPinoLogger(SaveAppearanceIconUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: SaveAppearanceIconInput): Promise<AppearanceIconEntity> {
    const payload: Partial<AppearanceIconEntity> = {
      name: input.name,
      description: input.description?.trim() || null,
      definition: input.definition,
      assets: input.assets,
      fallback: input.fallback ?? null,
    };

    if (input.marketplaceId !== undefined) payload.marketplaceId = input.marketplaceId;
    return this.iconRepository.saveManagedAppearanceIcon(input, payload);
  }
}
