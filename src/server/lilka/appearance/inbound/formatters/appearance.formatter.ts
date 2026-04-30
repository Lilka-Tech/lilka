import { Injectable } from '@nestjs/common';
import type { AppearanceIconThemeEntity } from '../../domain/entities/appearance-icon-theme.entity';
import type { AppearancePreferenceEntity } from '../../domain/entities/appearance-preference.entity';
import type { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

@Injectable()
export class AppearanceFormatter {
  toThemeResponse(theme: AppearanceThemeEntity) {
    return {
      id: theme.id,
      manifestVersion: '1.0' as const,
      type: 'theme' as const,
      name: theme.name,
      description: theme.description,
      semver: theme.semver,
      modeHint: theme.modeHint,
      tokens: theme.tokens,
      preview: theme.preview ?? undefined,
      sourceListingId: theme.sourceListingId,
      createdAt: theme.createdAt.toISOString(),
      updatedAt: theme.updatedAt.toISOString(),
    };
  }

  toIconThemeResponse(iconTheme: AppearanceIconThemeEntity) {
    return {
      id: iconTheme.id,
      manifestVersion: '1.0' as const,
      type: 'iconTheme' as const,
      name: iconTheme.name,
      description: iconTheme.description,
      semver: iconTheme.semver,
      fileIcons: iconTheme.fileIcons,
      folderIcons: iconTheme.folderIcons,
      fallback: iconTheme.fallback,
      sourceListingId: iconTheme.sourceListingId,
      createdAt: iconTheme.createdAt.toISOString(),
      updatedAt: iconTheme.updatedAt.toISOString(),
    };
  }

  toPreferencesResponse(preferences: AppearancePreferenceEntity) {
    return {
      id: preferences.id,
      activeThemeId: preferences.activeThemeId,
      activeIconThemeId: preferences.activeIconThemeId,
      workspaceNavPlacement: preferences.workspaceNavPlacement,
      codeActivityPlacement: preferences.codeActivityPlacement,
      codeChatPlacement: preferences.codeChatPlacement,
      codePanelPlacement: preferences.codePanelPlacement,
    };
  }
}
