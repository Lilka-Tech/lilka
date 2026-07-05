import type { SaveRemoteSkillInput } from '@/server/lilka/skills/domain/types/skill-catalog.types';
import { isAppearanceCatalogPlaceholder } from '@/server/shared/marketplace/appearance-catalog.constants';
import type { MarketItem } from './types';

type DownloadedSkill = {
  name: string;
  description: string;
  artifact: {
    files: SaveRemoteSkillInput['files'] | null;
  };
};

type DownloadedTheme = {
  marketplaceId: string;
  name: string;
  description: string | null;
  tokens: Record<string, string>;
  background: Record<string, unknown> | null;
  ui: Record<string, unknown> | null;
  editor: Record<string, unknown> | null;
  preview: Record<string, unknown> | null;
};

type DownloadedIcon = {
  marketplaceId: string;
  name: string;
  description: string | null;
  definition: Record<string, unknown>;
  assets: Record<string, string>;
  fallback: Record<string, unknown> | null;
};

type DownloadedAgency = {
  artifact: {
    packageJson: Record<string, unknown>;
  };
};

export type MarketInstallDispatch = {
  saveAppearanceTheme: (input: {
    marketplaceId: string;
    name: string;
    description?: string | null;
    tokens: Record<string, string>;
    background?: Record<string, unknown> | null;
    ui?: Record<string, unknown> | null;
    editor?: Record<string, unknown> | null;
    preview?: Record<string, unknown> | null;
    activate?: boolean;
  }) => Promise<{ id: string }>;
  saveAppearanceIcon: (input: {
    marketplaceId: string;
    name: string;
    description?: string | null;
    definition: Record<string, unknown>;
    assets: Record<string, string>;
    fallback?: Record<string, unknown> | null;
    activate?: boolean;
  }) => Promise<{ id: string }>;
  saveRemoteSkill: (input: SaveRemoteSkillInput) => Promise<unknown>;
  importPackage: (input: Record<string, unknown>) => Promise<unknown>;
  downloadSkill: (input: { ref: string }) => Promise<DownloadedSkill>;
  downloadTheme: (input: { marketplaceId: string }) => Promise<DownloadedTheme>;
  downloadIcon: (input: { marketplaceId: string }) => Promise<DownloadedIcon>;
  downloadAgency: (input: { id: string }) => Promise<DownloadedAgency>;
};

export async function dispatchMarketInstall(item: MarketItem, dispatch: MarketInstallDispatch): Promise<void> {
  if (item.skillCatalogRef && item.installed) return;

  if (item.appearanceMarketplaceId && item.type === 'theme') {
    if (item.active) return;
    const theme = await dispatch.downloadTheme({ marketplaceId: item.appearanceMarketplaceId });
    if (isAppearanceCatalogPlaceholder(theme.tokens)) {
      throw new Error('Não foi possível baixar o tema. Tente outro item ou busque novamente.');
    }
    await dispatch.saveAppearanceTheme({
      marketplaceId: theme.marketplaceId,
      name: theme.name,
      description: theme.description,
      tokens: theme.tokens,
      background: theme.background,
      ui: theme.ui,
      editor: theme.editor,
      preview: theme.preview,
      activate: true,
    });
    return;
  }

  if (item.appearanceMarketplaceId && item.type === 'iconTheme') {
    if (item.active) return;
    const icon = await dispatch.downloadIcon({ marketplaceId: item.appearanceMarketplaceId });
    if (isAppearanceCatalogPlaceholder(icon.definition as Record<string, string>) || Object.keys(icon.assets).length === 0) {
      throw new Error('Não foi possível baixar o pacote de ícones. Tente outro item ou busque novamente.');
    }
    await dispatch.saveAppearanceIcon({
      marketplaceId: icon.marketplaceId,
      name: icon.name,
      description: icon.description,
      definition: icon.definition,
      assets: icon.assets,
      fallback: icon.fallback,
      activate: true,
    });
    return;
  }

  if (item.skillCatalogRef && !item.installed) {
    const skill = await dispatch.downloadSkill({ ref: item.skillCatalogRef });
    if (!skill.artifact.files?.length) throw new Error('Skill download returned no files.');
    await dispatch.saveRemoteSkill({ name: skill.name, description: skill.description, files: skill.artifact.files });
    return;
  }

  if (item.agencyCatalogId && (item.type === 'agent' || item.type === 'agency')) {
    const entry = await dispatch.downloadAgency({ id: item.agencyCatalogId });
    await dispatch.importPackage(entry.artifact.packageJson);
    return;
  }

  throw new Error('Este item do marketplace não pode ser instalado.');
}
