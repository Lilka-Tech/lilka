import { Injectable } from '@nestjs/common';
import { BUILTIN_COLOR_THEME_ID, BUILTIN_ICON_THEME_ID, DEFAULT_CODE_HIDDEN_FILE_PATTERNS } from '@/server/shared/schemas/appearance-schemas';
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
      definition: iconTheme.definition ?? undefined,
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
      colorThemeId: preferences.colorThemeId ?? preferences.activeThemeId ?? BUILTIN_COLOR_THEME_ID,
      defaultIconThemeId: preferences.defaultIconThemeId ?? preferences.activeIconThemeId ?? BUILTIN_ICON_THEME_ID,
      codeIconThemeId: preferences.codeIconThemeId ?? null,
      coworkIconThemeId: preferences.coworkIconThemeId ?? null,
      productIconThemeId: preferences.productIconThemeId ?? null,
      workspaceNavPlacement: preferences.workspaceNavPlacement,
      codeActivityPlacement: preferences.codeActivityPlacement,
      codeChatPlacement: preferences.codeChatPlacement,
      codeHideConfiguredFiles: preferences.codeHideConfiguredFiles ?? true,
      codeShowGitIgnoredFiles: preferences.codeShowGitIgnoredFiles ?? false,
      codeHiddenFilePatterns: preferences.codeHiddenFilePatterns?.length ? preferences.codeHiddenFilePatterns : [...DEFAULT_CODE_HIDDEN_FILE_PATTERNS],
    };
  }
}
