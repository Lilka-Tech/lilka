import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AppearanceExtensionEntity } from '../entities/appearance-extension.entity';
import { AppearanceIconThemeEntity } from '../entities/appearance-icon-theme.entity';
import { AppearancePreferenceEntity } from '../entities/appearance-preference.entity';
import { AppearanceThemeEntity } from '../entities/appearance-theme.entity';

@Injectable()
export class AppearanceRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AppearanceThemeEntity)
    private readonly themeRepo: Repository<AppearanceThemeEntity>,
    @InjectRepository(AppearanceIconThemeEntity)
    private readonly iconThemeRepo: Repository<AppearanceIconThemeEntity>,
    @InjectRepository(AppearanceExtensionEntity)
    private readonly extensionRepo: Repository<AppearanceExtensionEntity>,
    @InjectRepository(AppearancePreferenceEntity)
    private readonly preferenceRepo: Repository<AppearancePreferenceEntity>,
  ) {}

  async listThemes(): Promise<AppearanceThemeEntity[]> {
    this.logger.info('listThemes input={}');
    const result = await this.themeRepo.find({ order: { updatedAt: 'DESC' } });
    this.logger.info(`listThemes completed count=${result.length}`);
    return result;
  }

  async listIconThemes(): Promise<AppearanceIconThemeEntity[]> {
    this.logger.info('listIconThemes input={}');
    const result = await this.iconThemeRepo.find({ order: { updatedAt: 'DESC' } });
    this.logger.info(`listIconThemes completed count=${result.length}`);
    return result;
  }

  async listInstalledExtensions(): Promise<AppearanceExtensionEntity[]> {
    this.logger.info('listInstalledExtensions input={}');
    const result = await this.extensionRepo.find({ where: { enabled: true }, order: { updatedAt: 'DESC' } });
    this.logger.info(`listInstalledExtensions completed count=${result.length}`);
    return result;
  }

  async findThemeById(id: string): Promise<AppearanceThemeEntity | null> {
    this.logger.info(`findThemeById input=${id}`);
    const result = await this.themeRepo.findOne({ where: { id } });
    this.logger.info('findThemeById completed');
    return result;
  }

  async findIconThemeById(id: string): Promise<AppearanceIconThemeEntity | null> {
    this.logger.info(`findIconThemeById input=${id}`);
    const result = await this.iconThemeRepo.findOne({ where: { id } });
    this.logger.info('findIconThemeById completed');
    return result;
  }

  async saveTheme(entity: AppearanceThemeEntity): Promise<AppearanceThemeEntity> {
    this.logger.info(`saveTheme input=${entity.name}`);
    const result = await this.themeRepo.save(entity);
    this.logger.info(`saveTheme completed id=${result.id}`);
    return result;
  }

  async saveIconTheme(entity: AppearanceIconThemeEntity): Promise<AppearanceIconThemeEntity> {
    this.logger.info(`saveIconTheme input=${entity.name}`);
    const result = await this.iconThemeRepo.save(entity);
    this.logger.info(`saveIconTheme completed id=${result.id}`);
    return result;
  }

  createTheme(data: Partial<AppearanceThemeEntity>): AppearanceThemeEntity {
    return this.themeRepo.create(data);
  }

  createIconTheme(data: Partial<AppearanceIconThemeEntity>): AppearanceIconThemeEntity {
    return this.iconThemeRepo.create(data);
  }

  createExtension(data: Partial<AppearanceExtensionEntity>): AppearanceExtensionEntity {
    return this.extensionRepo.create(data);
  }

  async saveExtension(entity: AppearanceExtensionEntity): Promise<AppearanceExtensionEntity> {
    this.logger.info(`saveExtension input=${entity.id}`);
    const result = await this.extensionRepo.save(entity);
    this.logger.info(`saveExtension completed id=${result.id}`);
    return result;
  }

  async deleteTheme(id: string): Promise<boolean> {
    this.logger.info(`deleteTheme input=${id}`);
    const result = await this.themeRepo.delete(id);
    this.logger.info('deleteTheme completed');
    return Boolean(result.affected);
  }

  async deleteIconTheme(id: string): Promise<boolean> {
    this.logger.info(`deleteIconTheme input=${id}`);
    const result = await this.iconThemeRepo.delete(id);
    this.logger.info('deleteIconTheme completed');
    return Boolean(result.affected);
  }

  async getOrCreatePreferences(): Promise<AppearancePreferenceEntity> {
    this.logger.info('getOrCreatePreferences input={}');
    const existing = await this.preferenceRepo.findOne({ where: {} });
    if (existing) {
      this.logger.info(`getOrCreatePreferences completed id=${existing.id}`);
      return existing;
    }
    const created = await this.preferenceRepo.save(this.preferenceRepo.create({}));
    this.logger.info(`getOrCreatePreferences created id=${created.id}`);
    return created;
  }

  async savePreferences(entity: AppearancePreferenceEntity): Promise<AppearancePreferenceEntity> {
    this.logger.info(`savePreferences input=${entity.id}`);
    const result = await this.preferenceRepo.save(entity);
    this.logger.info('savePreferences completed');
    return result;
  }
}
