import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppearanceSourceContract } from '../../domain/contracts/appearance-source.contract';
import { MarketplaceAppearanceRepository } from '../../domain/repositories/marketplace-appearance.repository';

const SEED_THEMES = ['Dracula', 'One Dark Pro', 'Tokyo Night', 'Catppuccin', 'Gruvbox', 'Nord', 'Solarized', 'Monokai Pro'];

const SEED_ICONS = ['Material Icon Theme', 'vscode-icons', 'Catppuccin Icons'];

@Injectable()
export class AppearanceSeed implements OnModuleInit {
  constructor(
    @InjectPinoLogger(AppearanceSeed.name)
    private readonly logger: PinoLogger,
    private readonly source: AppearanceSourceContract,
    private readonly repository: MarketplaceAppearanceRepository,
  ) {}

  async onModuleInit(): Promise<void> {
    this.seedInBackground();
  }

  private seedInBackground(): void {
    this.seed().catch((err) => {
      this.logger.warn(`Appearance seed failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  private async seed(): Promise<void> {
    // Seed themes
    for (const query of SEED_THEMES) {
      try {
        const results = await this.source.searchThemes(query, 1);
        if (!results.length) continue;
        const theme = results[0];
        const existing = await this.repository.findThemeByMarketplaceId(theme.ref);
        if (existing) continue;
        await this.repository.saveTheme({
          marketplaceId: theme.ref,
          name: theme.name,
          description: theme.description,
          tokens: theme.tokens,
          background: null,
          ui: null,
          editor: theme.editor,
          preview: theme.preview,
        });
        this.logger.info(`Seeded theme: ${theme.name}`);
      } catch {
        // Skip individual failures
      }
    }

    // Seed icons
    for (const query of SEED_ICONS) {
      try {
        const results = await this.source.searchIcons(query, 1);
        if (!results.length) continue;
        const icon = results[0];
        const existing = await this.repository.findIconByMarketplaceId(icon.ref);
        if (existing) continue;
        await this.repository.saveIcon({
          marketplaceId: icon.ref,
          name: icon.name,
          description: icon.description,
          definition: icon.definition,
          assets: icon.assets,
          fallback: icon.fallback,
        });
        this.logger.info(`Seeded icon theme: ${icon.name}`);
      } catch {
        // Skip individual failures
      }
    }

    this.logger.info('Appearance seed complete');
  }
}
