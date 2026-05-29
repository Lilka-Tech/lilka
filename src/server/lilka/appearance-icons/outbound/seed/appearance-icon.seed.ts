import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceIconEntity } from '../../domain/entities/appearance-icon.entity';
import { AppearanceIconRepository } from '../../domain/repositories/appearance-icon.repository';
import { DefaultAppearanceIconData } from './default-appearance-icon.data';

@Injectable()
export class AppearanceIconSeed implements OnApplicationBootstrap {
  constructor(
    private readonly iconRepository: AppearanceIconRepository,
    private readonly defaultIconData: DefaultAppearanceIconData,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const defaultIcon = await this.upsertDefaultIcon();

    await this.activateDefaultWhenNoIconIsActive(defaultIcon.id);
  }

  private async upsertDefaultIcon(): Promise<AppearanceIconEntity> {
    const existingIcon = await this.findDefaultAppearanceIcon();

    return existingIcon ? this.updateDefaultAppearanceIcon(existingIcon.id, existingIcon.isActive) : this.createDefaultAppearanceIcon();
  }

  private async activateDefaultWhenNoIconIsActive(defaultIconId: UUID): Promise<void> {
    const icons = await this.iconRepository.listAppearanceIcons();
    if (icons.some((icon) => icon.isActive)) return;

    await this.iconRepository.deactivateAllAppearanceIcons();
    await this.iconRepository.updateAppearanceIcon(defaultIconId, { isActive: true });
  }

  private findDefaultAppearanceIcon(): Promise<AppearanceIconEntity | null> {
    return this.iconRepository.findAppearanceIconByName(this.defaultIconData.name);
  }

  private createDefaultAppearanceIcon(): Promise<AppearanceIconEntity> {
    return this.iconRepository.createAppearanceIcon({ ...this.defaultIconData.create(), isActive: false });
  }

  private updateDefaultAppearanceIcon(id: UUID, isActive: boolean): Promise<AppearanceIconEntity> {
    return this.iconRepository.updateAppearanceIcon(id, { ...this.defaultIconData.create(), isActive });
  }
}
