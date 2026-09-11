import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, DeepPartial, QueryDeepPartialEntity, Repository } from 'typeorm';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import { deleteManagedAppearance, saveManagedAppearance } from '@/server/shared/helpers/appearance-managed-mutations.helper';
import { runSerializedRepositoryWrite, runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { NATIVE_THEME_NAMES } from '@/server/shared/types/appearance-native-names';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceThemeEntity } from '../entities/appearance-theme.entity';

@Injectable()
export class AppearanceThemeRepository {
  constructor(
    @InjectRepository(AppearanceThemeEntity)
    private readonly themeRepository: Repository<AppearanceThemeEntity>,
    private readonly dataSource: DataSource,
    @InjectPinoLogger(AppearanceThemeRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  saveManagedAppearanceTheme(
    input: { id?: UUID | null; marketplaceId?: string | null; activate?: boolean; name: string },
    payload: DeepPartial<AppearanceThemeEntity>,
  ): Promise<AppearanceThemeEntity> {
    return saveManagedAppearance(this.dataSource, AppearanceThemeEntity, NATIVE_THEME_NAMES, input, payload);
  }

  deleteManagedAppearanceTheme(id: UUID, expectedMarketplaceId?: string): Promise<AppearanceThemeEntity> {
    return deleteManagedAppearance(this.dataSource, AppearanceThemeEntity, NATIVE_THEME_NAMES, id, {
      expectedMarketplaceId,
      artifactType: 'theme',
      marketplaceInstallationEntity: MarketplaceInstallationEntity,
    });
  }

  async listAppearanceThemes(): Promise<AppearanceThemeEntity[]> {
    this.logger.info('Listing appearance themes');

    const themes = await this.themeRepository.find({ order: { updatedAt: 'DESC' } });

    this.logger.info(`Found ${themes.length} appearance themes`);

    return themes;
  }

  async findAppearanceThemeById(id: UUID): Promise<AppearanceThemeEntity> {
    this.logger.info(`Querying appearance theme with id ${id}`);

    const theme = await this.themeRepository.findOne({ where: { id } });

    if (!theme) throw new NotFoundException(`Appearance theme with id ${id} not found`);

    this.logger.info(`Appearance theme with id ${id} found`);

    return theme;
  }

  async findAppearanceThemeByMarketplaceId(marketplaceId: string): Promise<AppearanceThemeEntity> {
    this.logger.info(`Querying appearance theme with marketplace id ${marketplaceId}`);

    const theme = await this.themeRepository.findOne({ where: { marketplaceId } });

    if (!theme) throw new NotFoundException(`Appearance theme with marketplace id ${marketplaceId} not found`);

    this.logger.info(`Appearance theme with marketplace id ${marketplaceId} found`);

    return theme;
  }

  async findAppearanceThemeByMarketplaceIdOrNull(marketplaceId: string): Promise<AppearanceThemeEntity | null> {
    return this.themeRepository.findOne({ where: { marketplaceId } });
  }

  async findAppearanceThemeByName(name: string): Promise<AppearanceThemeEntity | null> {
    this.logger.info(`Querying appearance theme with name ${name}`);

    const theme = await this.themeRepository.findOne({ where: { name } });

    this.logger.info(theme ? `Appearance theme with name ${name} found` : `Appearance theme with name ${name} not found`);

    return theme;
  }

  async findActiveAppearanceTheme(): Promise<AppearanceThemeEntity> {
    this.logger.info('Querying active appearance theme');

    const theme = await this.themeRepository.findOne({
      where: { isActive: true },
      order: { updatedAt: 'DESC' },
    });

    if (!theme) throw new NotFoundException(`Active appearance theme not found`);

    this.logger.info(`Active appearance theme with id ${theme.id} found`);

    return theme;
  }

  async createAppearanceTheme(theme: DeepPartial<AppearanceThemeEntity>): Promise<AppearanceThemeEntity> {
    this.logger.info(`Creating appearance theme ${theme.name}`);

    const result = await runSerializedRepositoryWrite(this.themeRepository, () => this.themeRepository.save(this.themeRepository.create(theme)));

    this.logger.info(`Appearance theme with id ${result.id} created`);

    return result;
  }

  async updateAppearanceTheme(id: UUID, theme: DeepPartial<AppearanceThemeEntity>): Promise<AppearanceThemeEntity> {
    this.logger.info(`Updating appearance theme with id ${id}`);

    await runSerializedRepositoryWrite(this.themeRepository, () => this.themeRepository.update(id, theme as QueryDeepPartialEntity<AppearanceThemeEntity>));

    const updated = await this.findAppearanceThemeById(id);

    this.logger.info(`Appearance theme with id ${id} updated`);

    return updated;
  }

  async deactivateAllAppearanceThemes(): Promise<void> {
    this.logger.info('Deactivating appearance themes');

    const result = await this.themeRepository.createQueryBuilder().update(AppearanceThemeEntity).set({ isActive: false }).execute();

    this.logger.info(`Deactivated ${result.affected ?? 0} appearance themes`);
  }

  async activateAppearanceTheme(id: UUID): Promise<AppearanceThemeEntity> {
    this.logger.info(`Activating appearance theme with id ${id}`);

    const activatedTheme = await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.createQueryBuilder().update(AppearanceThemeEntity).set({ isActive: false }).execute();
      await manager.update(AppearanceThemeEntity, { id }, { isActive: true });
      const theme = await manager.findOne(AppearanceThemeEntity, { where: { id } });
      if (!theme) throw new NotFoundException(`Appearance theme with id ${id} not found`);
      return theme;
    });

    this.logger.info(`Appearance theme activated with id ${activatedTheme.id}`);

    return activatedTheme;
  }

  async deleteAppearanceTheme(id: UUID): Promise<AppearanceThemeEntity> {
    this.logger.info(`Deleting appearance theme with id ${id}`);

    const deleted = await this.findAppearanceThemeById(id);

    await runSerializedRepositoryWrite(this.themeRepository, () => this.themeRepository.delete(id));

    this.logger.info(`Appearance theme with id ${id} deleted`);

    return deleted;
  }
}
