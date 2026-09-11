import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, DeepPartial, QueryDeepPartialEntity, Repository } from 'typeorm';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import { deleteManagedAppearance, saveManagedAppearance } from '@/server/shared/helpers/appearance-managed-mutations.helper';
import { runSerializedRepositoryWrite, runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { NATIVE_ICON_NAMES } from '@/server/shared/types/appearance-native-names';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceIconEntity } from '../entities/appearance-icon.entity';

@Injectable()
export class AppearanceIconRepository {
  constructor(
    @InjectRepository(AppearanceIconEntity)
    private readonly iconRepository: Repository<AppearanceIconEntity>,
    private readonly dataSource: DataSource,
    @InjectPinoLogger(AppearanceIconRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  saveManagedAppearanceIcon(
    input: { id?: UUID | null; marketplaceId?: string | null; activate?: boolean; name: string },
    payload: DeepPartial<AppearanceIconEntity>,
  ): Promise<AppearanceIconEntity> {
    return saveManagedAppearance(this.dataSource, AppearanceIconEntity, NATIVE_ICON_NAMES, input, payload);
  }

  deleteManagedAppearanceIcon(id: UUID, expectedMarketplaceId?: string): Promise<AppearanceIconEntity> {
    return deleteManagedAppearance(this.dataSource, AppearanceIconEntity, NATIVE_ICON_NAMES, id, {
      expectedMarketplaceId,
      artifactType: 'iconTheme',
      marketplaceInstallationEntity: MarketplaceInstallationEntity,
    });
  }

  async listAppearanceIcons(): Promise<AppearanceIconEntity[]> {
    this.logger.info('Listing appearance icons');

    const icons = await this.iconRepository.find({ order: { updatedAt: 'DESC' } });

    this.logger.info(`Found ${icons.length} appearance icons`);

    return icons;
  }

  async findAppearanceIconById(id: UUID): Promise<AppearanceIconEntity> {
    this.logger.info(`Querying appearance icon with id ${id}`);

    const icon = await this.iconRepository.findOne({ where: { id } });

    if (!icon) throw new NotFoundException(`Appearance icon with id ${id} not found`);

    this.logger.info(`Appearance icon with id ${id} found`);

    return icon;
  }

  async findAppearanceIconByMarketplaceId(marketplaceId: string): Promise<AppearanceIconEntity> {
    this.logger.info(`Querying appearance icon with marketplace id ${marketplaceId}`);

    const icon = await this.iconRepository.findOne({ where: { marketplaceId } });

    if (!icon) throw new NotFoundException(`Appearance icon with marketplace id ${marketplaceId} not found`);

    this.logger.info(`Appearance icon with marketplace id ${marketplaceId} found`);

    return icon;
  }

  async findAppearanceIconByMarketplaceIdOrNull(marketplaceId: string): Promise<AppearanceIconEntity | null> {
    return this.iconRepository.findOne({ where: { marketplaceId } });
  }

  async findAppearanceIconByName(name: string): Promise<AppearanceIconEntity | null> {
    this.logger.info(`Querying appearance icon with name ${name}`);

    const icon = await this.iconRepository.findOne({ where: { name } });

    this.logger.info(icon ? `Appearance icon with name ${name} found` : `Appearance icon with name ${name} not found`);

    return icon;
  }

  async findActiveAppearanceIcon(): Promise<AppearanceIconEntity> {
    this.logger.info('Querying active appearance icon');

    const icon = await this.iconRepository.findOne({
      where: { isActive: true },
      order: { updatedAt: 'DESC' },
    });

    if (!icon) throw new NotFoundException(`Active appearance icon not found`);

    this.logger.info(`Active appearance icon with id ${icon.id} found`);

    return icon;
  }

  async createAppearanceIcon(icon: DeepPartial<AppearanceIconEntity>): Promise<AppearanceIconEntity> {
    this.logger.info(`Creating appearance icon ${icon.name}`);

    const result = await runSerializedRepositoryWrite(this.iconRepository, () => this.iconRepository.save(this.iconRepository.create(icon)));

    this.logger.info(`Appearance icon with id ${result.id} created`);

    return result;
  }

  async updateAppearanceIcon(id: UUID, icon: DeepPartial<AppearanceIconEntity>): Promise<AppearanceIconEntity> {
    this.logger.info(`Updating appearance icon with id ${id}`);

    await runSerializedRepositoryWrite(this.iconRepository, () => this.iconRepository.update(id, icon as QueryDeepPartialEntity<AppearanceIconEntity>));

    const updated = await this.findAppearanceIconById(id);

    this.logger.info(`Appearance icon with id ${id} updated`);

    return updated;
  }

  async deactivateAllAppearanceIcons(): Promise<void> {
    this.logger.info('Deactivating appearance icons');

    const result = await this.iconRepository.createQueryBuilder().update(AppearanceIconEntity).set({ isActive: false }).execute();

    this.logger.info(`Deactivated ${result.affected ?? 0} appearance icons`);
  }

  async activateAppearanceIcon(id: UUID): Promise<AppearanceIconEntity> {
    this.logger.info(`Activating appearance icon with id ${id}`);

    const activatedIcon = await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.createQueryBuilder().update(AppearanceIconEntity).set({ isActive: false }).execute();
      await manager.update(AppearanceIconEntity, { id }, { isActive: true });
      const icon = await manager.findOne(AppearanceIconEntity, { where: { id } });
      if (!icon) throw new NotFoundException(`Appearance icon with id ${id} not found`);
      return icon;
    });

    this.logger.info(`Appearance icon activated with id ${activatedIcon.id}`);

    return activatedIcon;
  }

  async deleteAppearanceIcon(id: UUID): Promise<AppearanceIconEntity> {
    this.logger.info(`Deleting appearance icon with id ${id}`);

    const deleted = await this.findAppearanceIconById(id);

    await runSerializedRepositoryWrite(this.iconRepository, () => this.iconRepository.delete(id));

    this.logger.info(`Appearance icon with id ${id} deleted`);

    return deleted;
  }
}
