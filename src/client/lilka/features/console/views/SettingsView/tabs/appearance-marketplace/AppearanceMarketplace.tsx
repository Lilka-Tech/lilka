import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';
import type { MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceMarketplaceCard } from './AppearanceMarketplaceCard';
import { type AppearanceMarketplaceFilter, filterLabels, filterOptions, matchesFilter } from './appearance-marketplace.utils';

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  padding: 14,
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-bg-2)',
};

const mutedStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

const cardGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
  gap: 10,
};

const searchInputStyle: CSSProperties = {
  ...inputStyle,
  flex: 1,
  minWidth: 140,
  maxWidth: 260,
};

const countBadgeStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 18,
  height: 18,
  padding: '0 5px',
  borderRadius: 9,
  fontSize: 10,
  fontWeight: 700,
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

export function AppearanceMarketplace() {
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<AppearanceMarketplaceFilter>('all');
  const [search, setSearch] = useState('');
  const [installError, setInstallError] = useState<string | null>(null);
  const marketplaceQuery = trpc.appearanceRouter.listMarketplaceAppearanceExtensions.useQuery(
    { filter, query: search.trim() || undefined, limit: 24 },
    { staleTime: 30_000 },
  );
  const importLocalExtension = trpc.appearanceRouter.importLocalAppearanceExtension.useMutation({
    onSuccess: () => {
      setInstallError(null);
      void utils.appearanceRouter.listInstalledAppearanceExtensions.invalidate();
      void utils.appearanceRouter.listMarketplaceAppearanceExtensions.invalidate();
      void utils.appearanceRouter.listAvailableColorThemes.invalidate();
      void utils.appearanceRouter.listAvailableIconThemes.invalidate();
      void utils.appearanceRouter.getEffectiveColorTheme.invalidate();
      void utils.appearanceRouter.getEffectiveIconThemeForSpace.invalidate();
      void utils.appearanceRouter.resolveIcons.invalidate();
      void utils.appearanceRouter.getActiveAppearance.invalidate();
    },
    onError: (error) => setInstallError(error.message),
  });
  const installMarketplaceExtension = trpc.appearanceRouter.installMarketplaceAppearanceExtension.useMutation({
    onSuccess: () => {
      setInstallError(null);
      void utils.appearanceRouter.listInstalledAppearanceExtensions.invalidate();
      void utils.appearanceRouter.listMarketplaceAppearanceExtensions.invalidate();
      void utils.appearanceRouter.listAvailableColorThemes.invalidate();
      void utils.appearanceRouter.listAvailableIconThemes.invalidate();
      void utils.appearanceRouter.getEffectiveColorTheme.invalidate();
      void utils.appearanceRouter.getEffectiveIconThemeForSpace.invalidate();
      void utils.appearanceRouter.resolveIcons.invalidate();
      void utils.appearanceRouter.getActiveAppearance.invalidate();
    },
    onError: (error) => setInstallError(error.message),
  });

  const catalog = useMemo(() => marketplaceQuery.data ?? [], [marketplaceQuery.data]);

  const filteredCatalog = useMemo(() => {
    const query = search.trim().toLowerCase();
    return catalog.filter((extension) => {
      if (!matchesFilter(extension, filter)) return false;
      if (!query) return true;
      const haystack = [extension.displayName, extension.name, extension.publisher, extension.description].join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }, [catalog, filter, search]);

  const isInstalling = importLocalExtension.isPending || installMarketplaceExtension.isPending;
  const installedCount = catalog.filter((extension) => extension.installed).length;
  const totalCount = catalog.length;

  function handleLocalImport() {
    const sourcePath = window.prompt('Caminho local da extensão de aparência (.vsix ou pasta local)');
    const normalizedPath = sourcePath?.trim();
    if (!normalizedPath) return;
    importLocalExtension.mutate({ sourcePath: normalizedPath });
  }

  function handleInstall(extension: MarketplaceAppearanceExtension) {
    if (!extension.installable || extension.installed || !extension.compatible) return;
    installMarketplaceExtension.mutate({ id: extension.id });
  }

  return (
    <section style={sectionStyle} aria-labelledby="appearance-marketplace-title">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, minWidth: 0 }}>
          <Icon name="Market" size="sm" />
          <div style={{ minWidth: 0 }}>
            <h2 id="appearance-marketplace-title" style={{ margin: 0, fontSize: 12.5, fontWeight: 650 }}>
              Marketplace
            </h2>
            <div style={mutedStyle}>Extensões visuais de temas de cores e ícones, sem executar código de extensão.</div>
            <div style={{ ...mutedStyle, marginTop: 4, display: 'flex', gap: 8 }}>
              <span style={countBadgeStyle}>{totalCount}</span>
              <span>disponíveis</span>
              <span style={{ ...countBadgeStyle, background: 'var(--lk-ok-soft)', color: 'var(--lk-ok)' }}>{installedCount}</span>
              <span>instaladas</span>
            </div>
          </div>
        </div>
        <Button size="sm" variant="default" disabled={isInstalling} onClick={handleLocalImport}>
          Importar local
        </Button>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div role="toolbar" aria-label="Filtros do marketplace de aparência" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {filterOptions.map((option) => (
            <Button
              key={option}
              size="sm"
              variant={filter === option ? 'primary' : 'default'}
              aria-pressed={filter === option}
              onClick={() => setFilter(option)}
            >
              {filterLabels[option]}
            </Button>
          ))}
        </div>
        <input
          type="search"
          placeholder="Buscar extensão..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          style={searchInputStyle}
          aria-label="Buscar extensões de aparência"
        />
      </div>

      <div style={cardGridStyle}>
        {filteredCatalog.map((extension) => (
          <AppearanceMarketplaceCard key={extension.id} extension={extension} isInstalling={isInstalling} onInstall={() => handleInstall(extension)} />
        ))}
      </div>

      {filteredCatalog.length === 0 ? <div style={mutedStyle}>Nenhuma extensão visual encontrada para este filtro.</div> : null}
      {(marketplaceQuery.error || installError) && (
        <div role="alert" style={{ ...mutedStyle, color: 'var(--lk-err)' }}>
          {installError ?? 'Não foi possível carregar o Marketplace de Appearance. Usando catálogo local quando disponível.'}
        </div>
      )}
    </section>
  );
}
