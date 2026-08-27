import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  MARKETPLACE_PUBLISHER_OPENVSX,
  SEED_ICON_QUERIES,
  SEED_ICON_TARGET_COUNT,
  SEED_THEME_QUERIES,
  SEED_THEME_TARGET_COUNT,
} from '@/server/shared/marketplace/marketplace-seed.constants';
import { AppearanceSourceContract } from '../../domain/contracts/appearance-source.contract';
import { MarketplaceAppearanceRepository } from '../../domain/repositories/marketplace-appearance.repository';

@Injectable()
export class AppearanceSeed implements OnModuleInit {
  constructor(
    @InjectPinoLogger(AppearanceSeed.name)
    private readonly logger: PinoLogger,
    private readonly source: AppearanceSourceContract,
    private readonly repository: MarketplaceAppearanceRepository,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test' || process.env.LILKA_SKIP_MARKETPLACE_SEEDS === 'true') return;
    this.seedInBackground();
  }

  private seedInBackground(): void {
    this.seed().catch((err) => {
      this.logger.warn(`Appearance seed failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  private async seed(): Promise<void> {
    const [existingThemes, existingIcons] = await Promise.all([
      this.repository.listThemes('', SEED_THEME_TARGET_COUNT),
      this.repository.listIcons('', SEED_ICON_TARGET_COUNT),
    ]);

    const themesAlreadySeeded = existingThemes.length >= SEED_THEME_TARGET_COUNT;
    const iconsAlreadySeeded = existingIcons.length >= SEED_ICON_TARGET_COUNT;

    if (themesAlreadySeeded && iconsAlreadySeeded) {
      this.logger.info(`Appearance seed skipped (${existingThemes.length} themes, ${existingIcons.length} icons already available)`);
      return;
    }

    const seededThemes = new Set<string>();
    if (!themesAlreadySeeded) {
      for (const query of SEED_THEME_QUERIES) {
        if (seededThemes.size >= SEED_THEME_TARGET_COUNT) break;
        try {
          const results = await this.source.listThemes(query, 1);
          if (!results.length) continue;
          const theme = results[0];
          if (seededThemes.has(theme.ref)) continue;
          const existing = await this.repository.findThemeByMarketplaceId(theme.ref);
          if (existing) {
            seededThemes.add(theme.ref);
            continue;
          }
          await this.repository.saveTheme({
            marketplaceId: theme.ref,
            name: theme.name,
            description: theme.description,
            tokens: theme.tokens,
            background: null,
            ui: null,
            editor: theme.editor,
            preview: theme.preview,
            publisherId: MARKETPLACE_PUBLISHER_OPENVSX,
            status: 'published',
            publishedAt: new Date(),
          });
          seededThemes.add(theme.ref);
          this.logger.info(`Seeded theme: ${theme.name}`);
        } catch (err) {
          this.logger.warn(`Skipped theme seed "${query}": ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } else {
      this.logger.info(`Theme seed skipped (${existingThemes.length} themes already available)`);
    }

    const seededIcons = new Set<string>();
    if (!iconsAlreadySeeded) {
      for (const query of SEED_ICON_QUERIES) {
        if (seededIcons.size >= SEED_ICON_TARGET_COUNT) break;
        try {
          const results = await this.source.listIcons(query, 1);
          if (!results.length) continue;
          const icon = results[0];
          if (seededIcons.has(icon.ref)) continue;
          const existing = await this.repository.findIconByMarketplaceId(icon.ref);
          if (existing) {
            seededIcons.add(icon.ref);
            continue;
          }
          await this.repository.saveIcon({
            marketplaceId: icon.ref,
            name: icon.name,
            description: icon.description,
            definition: icon.definition,
            assets: icon.assets,
            fallback: icon.fallback,
            publisherId: MARKETPLACE_PUBLISHER_OPENVSX,
            status: 'published',
            publishedAt: new Date(),
          });
          seededIcons.add(icon.ref);
          this.logger.info(`Seeded icon theme: ${icon.name}`);
        } catch (err) {
          this.logger.warn(`Skipped icon seed "${query}": ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } else {
      this.logger.info(`Icon seed skipped (${existingIcons.length} icons already available)`);
    }

    this.logger.info(
      `Appearance seed complete (${themesAlreadySeeded ? existingThemes.length : seededThemes.size} themes, ${iconsAlreadySeeded ? existingIcons.length : seededIcons.size} icons)`,
    );
  }
}
