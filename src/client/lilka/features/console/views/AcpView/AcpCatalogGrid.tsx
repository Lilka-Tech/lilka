import { useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem, type ConsoleCatalogGridSection } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { t as uiText } from '@/client/lilka/i18n';

export type AcpCatalogAgent = {
  id: string;
  name: string;
  version: string;
  description: string;
  website?: string;
  license?: string;
  icon?: string;
  featured: boolean;
  distributionType: 'npx' | 'binary' | 'path' | 'unsupported';
  installedProviderId?: string;
};

type AcpCatalogGridProps = {
  agents: AcpCatalogAgent[];
  isLoading: boolean;
  errorMessage?: string | null;
  installingId: string | null;
  onInstall: (registryId: string, options?: { createNewInstance?: boolean; profileMode?: 'default' | 'isolated' | 'auth_overlay' }) => void;
  onCustomAgent: () => void;
};

function distributionLabel(type: AcpCatalogAgent['distributionType']): string {
  switch (type) {
    case 'npx':
      return 'npx';
    case 'binary':
      return uiText('console.binary.0a7aa4');
    case 'path':
      return uiText('components.local.cli.ad892a');
    default:
      return uiText('console.unavailable.e451e5');
  }
}

function toCatalogItem(
  agent: AcpCatalogAgent,
  installingId: string | null,
  onInstall: (registryId: string, options?: { createNewInstance?: boolean; profileMode?: 'default' | 'isolated' | 'auth_overlay' }) => void,
): ConsoleCatalogGridItem {
  const installed = Boolean(agent.installedProviderId);
  const unsupported = agent.distributionType === 'unsupported';
  const busy = installingId === agent.id;

  return {
    id: agent.id,
    name: agent.name,
    description: unsupported ? uiText('console.this.agent.has.no.supported.distribution.for.this.platform.eb12bf') : agent.description,
    meta: `v${agent.version} · ${distributionLabel(agent.distributionType)}`,
    searchableText: agent.id,
    iconNode: (
      <div className="lk-acp-brand-icon" aria-hidden="true">
        {agent.icon ? <img src={agent.icon} alt="" /> : <Icon name="Model" size="sm" />}
      </div>
    ),
    badges: (
      <>
        {agent.featured ? <Chip tone="run">{uiText('components.highlight.c8ddc1')}</Chip> : null}
        {installed ? <Chip tone="ok">{uiText('components.installed.256806')}</Chip> : null}
      </>
    ),
    footer: (
      <>
        <Button
          variant={installed ? 'ghost' : 'primary'}
          size="sm"
          disabled={unsupported || busy}
          title={unsupported ? uiText('console.this.agent.has.no.supported.distribution.for.this.platform.eb12bf') : undefined}
          onClick={(event) => {
            event.stopPropagation();
            onInstall(agent.id);
          }}
        >
          {busy ? uiText('components.installing.199bac') : installed ? uiText('components.reinstall.f6fdf6') : uiText('components.install.ccb19c')}
        </Button>
        {installed && !unsupported ? (
          <Button
            variant="primary"
            size="sm"
            disabled={busy}
            onClick={(event) => {
              event.stopPropagation();
              onInstall(agent.id, { createNewInstance: true, profileMode: 'isolated' });
            }}
          >
            {uiText('acp.addInstance')}
          </Button>
        ) : null}
      </>
    ),
  };
}

export function AcpCatalogGrid({ agents, isLoading, errorMessage, installingId, onInstall, onCustomAgent }: AcpCatalogGridProps) {
  const sections = useMemo(() => {
    const featuredAgents = agents.filter((agent) => agent.featured);
    const otherAgents = agents.filter((agent) => !agent.featured);
    const result: ConsoleCatalogGridSection[] = [];

    if (featuredAgents.length > 0) {
      result.push({
        title: uiText('components.highlights.c0caf2'),
        items: featuredAgents.map((agent) => toCatalogItem(agent, installingId, onInstall)),
      });
    }

    if (otherAgents.length > 0) {
      result.push({
        title: uiText('components.acp.registry.d5ffa0'),
        items: otherAgents.map((agent) => toCatalogItem(agent, installingId, onInstall)),
      });
    }

    return result;
  }, [agents, installingId, onInstall]);

  return (
    <ConsoleCatalogGrid
      sections={sections}
      isLoading={isLoading}
      errorMessage={errorMessage}
      emptyTitle={uiText('console.no.agents.found.b2052a')}
      emptyDescription={uiText('console.adjust.the.filters.or.configure.a.custom.agent.183ce4')}
      searchPlaceholder={uiText('console.search.agents.85b6d6')}
      ariaLabel={uiText('console.acp.catalog.12389a')}
      toolbar={
        <Button variant="ghost" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onCustomAgent}>
          {uiText('console.custom.agent.8cff71')}
        </Button>
      }
    />
  );
}
