import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import type { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '../repositories/appearance-theme.repository';

export type SaveAppearanceThemeInput = {
  id?: UUID | null;
  marketplaceId?: string | null;
  activate?: boolean;
  name: string;
  description?: string | null;
  tokens: Record<string, string>;
  background?: Record<string, unknown> | null;
  ui?: Record<string, unknown> | null;
  editor?: Record<string, unknown> | null;
  preview?: Record<string, unknown> | null;
};

@Injectable()
export class SaveAppearanceThemeUseCase {
  constructor(
    private readonly themeRepository: AppearanceThemeRepository,
    @InjectPinoLogger(SaveAppearanceThemeUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: SaveAppearanceThemeInput): Promise<AppearanceThemeEntity> {
    if (input.activate) await this.themeRepository.deactivateAllAppearanceThemes();

    const payload: Partial<AppearanceThemeEntity> = {
      name: input.name,
      description: input.description?.trim() || null,
      tokens: input.tokens,
      background: input.background ?? null,
      ui: input.ui ?? null,
      editor: input.editor ?? null,
      preview: input.preview ?? null,
    };
    if (input.marketplaceId !== undefined) payload.marketplaceId = input.marketplaceId;
    if (input.activate !== undefined) payload.isActive = input.activate;

    // Upsert by marketplaceId if provided
    if (input.marketplaceId) {
      const existing = await this.themeRepository.findAppearanceThemeByMarketplaceIdOrNull(input.marketplaceId);
      if (existing) {
        this.logger.info(`Updating marketplace theme marketplaceId=${input.marketplaceId}`);
        return this.themeRepository.updateAppearanceTheme(existing.id, payload);
      }
    }

    if (input.id) {
      this.logger.info(`Saving local appearance theme id=${input.id}`);
      return this.themeRepository.updateAppearanceTheme(input.id, payload);
    }

    this.logger.info(`Creating appearance theme ${input.name}`);
    return this.themeRepository.createAppearanceTheme({ ...payload, marketplaceId: input.marketplaceId ?? null, isActive: input.activate ?? false });
  }
}
