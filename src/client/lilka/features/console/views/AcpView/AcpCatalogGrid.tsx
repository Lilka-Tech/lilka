import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';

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

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
  gap: 12,
};

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  padding: 14,
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  minHeight: 180,
};

const cardHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
};

const cardTitleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 600,
  color: 'var(--lk-fg)',
};

const cardDescStyle: CSSProperties = {
  fontSize: 12,
  lineHeight: 1.45,
  color: 'var(--lk-fg-3)',
  flex: 1,
};

const cardFooterStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  marginTop: 'auto',
};

const iconWrapStyle: CSSProperties = {
  width: 32,
  height: 32,
  borderRadius: 8,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  display: 'grid',
  placeItems: 'center',
  flexShrink: 0,
  overflow: 'hidden',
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

export function AcpCatalogGrid({ agents, isLoading, errorMessage, installingId, onInstall, onCustomAgent }: AcpCatalogGridProps) {
  const [search, setSearch] = useState('');
  const [featuredOnly, setFeaturedOnly] = useState(false);

  const filteredAgents = useMemo(() => {
    const term = search.trim().toLowerCase();
    return agents.filter((agent) => {
      if (featuredOnly && !agent.featured) return false;
      if (!term) return true;
      return `${agent.name} ${agent.description} ${agent.id}`.toLowerCase().includes(term);
    });
  }, [agents, featuredOnly, search]);

  const featuredAgents = filteredAgents.filter((agent) => agent.featured);
  const otherAgents = filteredAgents.filter((agent) => !agent.featured);

  const renderCard = (agent: AcpCatalogAgent) => {
    const installed = Boolean(agent.installedProviderId);
    const unsupported = agent.distributionType === 'unsupported';
    const busy = installingId === agent.id;

    return (
      <article key={agent.id} style={cardStyle} aria-label={agent.name}>
        <div style={cardHeaderStyle}>
          <div style={iconWrapStyle}>
            {agent.icon ? <img src={agent.icon} alt="" width={20} height={20} style={{ display: 'block' }} /> : <Icon name="Model" size="sm" />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div style={cardTitleStyle}>{agent.name}</div>
              {agent.featured ? <Chip tone="run">Destaque</Chip> : null}
              {installed ? <Chip tone="ok">Instalado</Chip> : null}
            </div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>
              v{agent.version} · {distributionLabel(agent.distributionType)}
            </div>
          </div>
        </div>
        <p style={cardDescStyle}>{agent.description}</p>
        {unsupported ? (
          <p style={{ ...cardDescStyle, margin: 0, fontSize: 11, color: 'var(--lk-fg-3)' }}>Este agente não possui distribuição suportada nesta plataforma.</p>
        ) : null}
        <div style={cardFooterStyle}>
          {agent.website ? (
            <a href={agent.website} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
              Documentação
            </a>
          ) : (
            <span />
          )}
          <Button
            variant={installed ? 'ghost' : 'primary'}
            size="sm"
            disabled={unsupported || busy}
            title={unsupported ? 'Este agente não possui distribuição suportada nesta plataforma.' : undefined}
            onClick={() => onInstall(agent.id)}
          >
            {busy ? 'Instalando...' : installed ? 'Reinstalar' : 'Instalar'}
          </Button>
        </div>
      </article>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            aria-label="Buscar agentes ACP"
            placeholder="Buscar agentes..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            style={{ ...inputStyle, paddingLeft: 28, width: '100%' }}
          />
        </div>
        <Button variant={featuredOnly ? 'primary' : 'ghost'} size="sm" onClick={() => setFeaturedOnly((current) => !current)}>
          Destaques
        </Button>
        <Button variant="ghost" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onCustomAgent}>
          Agente personalizado
        </Button>
      </div>

      {errorMessage ? (
        <InlineStatus tone="error" compact>
          {errorMessage}
        </InlineStatus>
      ) : null}
      {isLoading ? <InlineStatus compact>Carregando catálogo ACP...</InlineStatus> : null}

      {!isLoading && featuredAgents.length > 0 ? (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)', textTransform: 'uppercase', letterSpacing: 0.4 }}>Destaques</h3>
          <div style={gridStyle}>{featuredAgents.map(renderCard)}</div>
        </section>
      ) : null}

      {!isLoading && otherAgents.length > 0 ? (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)', textTransform: 'uppercase', letterSpacing: 0.4 }}>Registry ACP</h3>
          <div style={gridStyle}>{otherAgents.map(renderCard)}</div>
        </section>
      ) : null}

      {!isLoading && filteredAgents.length === 0 ? <InlineStatus compact>Nenhum agente encontrado para os filtros atuais.</InlineStatus> : null}
    </div>
  );
}
