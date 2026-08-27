import { useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem, type ConsoleCatalogGridSection } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';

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
  onInstall: (registryId: string) => void;
  onCustomAgent: () => void;
};

function distributionLabel(type: AcpCatalogAgent['distributionType']): string {
  switch (type) {
    case 'npx':
      return 'npx';
    case 'binary':
      return 'binário';
    case 'path':
      return 'CLI local';
    default:
      return 'indisponível';
  }
}

function toCatalogItem(agent: AcpCatalogAgent, installingId: string | null, onInstall: (registryId: string) => void): ConsoleCatalogGridItem {
  const installed = Boolean(agent.installedProviderId);
  const unsupported = agent.distributionType === 'unsupported';
  const busy = installingId === agent.id;

  return {
    id: agent.id,
    name: agent.name,
    description: unsupported ? 'Este agente não possui distribuição suportada nesta plataforma.' : agent.description,
    meta: `v${agent.version} · ${distributionLabel(agent.distributionType)}`,
    searchableText: agent.id,
    iconNode: (
      <div className="lk-acp-brand-icon" aria-hidden="true">
        {agent.icon ? <img src={agent.icon} alt="" /> : <Icon name="Model" size="sm" />}
      </div>
    ),
    badges: (
      <>
        {agent.featured ? <Chip tone="run">Destaque</Chip> : null}
        {installed ? <Chip tone="ok">Instalado</Chip> : null}
      </>
    ),
    footer: (
      <Button
        variant={installed ? 'ghost' : 'primary'}
        size="sm"
        disabled={unsupported || busy}
        title={unsupported ? 'Este agente não possui distribuição suportada nesta plataforma.' : undefined}
        onClick={(event) => {
          event.stopPropagation();
          onInstall(agent.id);
        }}
      >
        {busy ? 'Instalando...' : installed ? 'Reinstalar' : 'Instalar'}
      </Button>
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
        title: 'Destaques',
        items: featuredAgents.map((agent) => toCatalogItem(agent, installingId, onInstall)),
      });
    }

    if (otherAgents.length > 0) {
      result.push({
        title: 'Registry ACP',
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
      emptyTitle="Nenhum agente encontrado"
      emptyDescription="Ajuste os filtros ou configure um agente personalizado."
      searchPlaceholder="Buscar agentes..."
      ariaLabel="Catálogo ACP"
      toolbar={
        <Button variant="ghost" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onCustomAgent}>
          Agente personalizado
        </Button>
      }
    />
  );
}
