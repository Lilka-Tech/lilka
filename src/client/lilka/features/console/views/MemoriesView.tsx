// @ts-nocheck
import { Brain } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const listStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: 16 };
const rowStyle: CSSProperties = { padding: '10px 14px', borderRadius: 6, border: '1px solid var(--lk-border)', marginBottom: 6 };
const formStyle: CSSProperties = {
  padding: 16,
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
  alignItems: 'flex-end',
};

type Tab = 'memories' | 'strategies';

const tabs: TopBarTabDef[] = [
  { id: 'memories', label: 'Memórias' },
  { id: 'strategies', label: 'Estratégias' },
];

export function MemoriesView() {
  const [tab, setTab] = useState<Tab>('memories');

  return (
    <section style={rootStyle} aria-label="Memories">
      <TopBar
        icon="Prompt"
        title="Memories"
        subtitle="Memórias persistentes e estratégias de retenção."
        tabs={tabs}
        activeTab={tab}
        onTabChange={(id) => setTab(id as Tab)}
      />
      {tab === 'memories' ? <MemoriesTab /> : <StrategiesTab />}
    </section>
  );
}

function MemoriesTab() {
  const utils = trpc.useUtils();
  const memoriesQuery = trpc.memoryRouter.queryMemories.useQuery({ scopeType: MemoryScopeType.USER });
  const createMutation = trpc.memoryRouter.createMemory.useMutation({ onSuccess: () => utils.memoryRouter.queryMemories.invalidate() });

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const memories = (memoriesQuery.data ?? []) as Array<{ id: string; title: string; content: string; active: boolean; scopeType: string; createdAt: string }>;

  const handleCreate = () => {
    if (!title.trim() || !content.trim()) return;
    createMutation.mutate({ scopeType: MemoryScopeType.USER, title: title.trim(), content: content.trim() });
    setTitle('');
    setContent('');
  };

  return (
    <>
      <div style={formStyle}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 160px' }}>
          <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600 }}>Título</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Preferência de estilo" style={inputStyle} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '2 1 280px' }}>
          <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600 }}>Conteúdo</span>
          <input value={content} onChange={(e) => setContent(e.target.value)} placeholder="Sempre usar TypeScript strict…" style={inputStyle} />
        </label>
        <Button variant="primary" size="sm" onClick={handleCreate} disabled={createMutation.isPending || !title.trim() || !content.trim()}>
          {createMutation.isPending ? 'Criando...' : 'Criar memória'}
        </Button>
      </div>
      <div style={listStyle}>
        {memoriesQuery.isLoading && (
          <InlineStatus>Carregando memórias do usuário. Cada item mostra título, escopo e conteúdo que será reaproveitado pelos agentes.</InlineStatus>
        )}
        {memoriesQuery.isError && (
          <InlineStatus tone="error">
            Não foi possível carregar memórias. Verifique o servidor local antes de criar ou revisar contexto persistente.
          </InlineStatus>
        )}
        {!memoriesQuery.isLoading && !memoriesQuery.isError && memories.length === 0 && (
          <EmptyState
            icon={Brain}
            title="Registre uma memória do usuário"
            description="Use memórias para guardar preferências ou contexto recorrente que deve acompanhar novas conversas."
            actions={[{ label: 'Preparar memória', variant: 'primary', onClick: () => setTitle('Preferência de trabalho') }]}
          />
        )}
        {memories.map((m) => (
          <div key={m.id} style={rowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: m.active ? 'var(--lk-ok)' : 'var(--lk-fg-4)' }} />
              <span style={{ fontSize: 13, fontWeight: 600 }}>{m.title}</span>
              <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', marginLeft: 'auto' }}>{m.scopeType}</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 4, whiteSpace: 'pre-wrap', maxHeight: 60, overflow: 'hidden' }}>{m.content}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function StrategiesTab() {
  const utils = trpc.useUtils();
  const strategiesQuery = trpc.memoryStrategyRouter.queryStrategies.useQuery();
  const updateMutation = trpc.memoryStrategyRouter.updateStrategy.useMutation({ onSuccess: () => utils.memoryStrategyRouter.queryStrategies.invalidate() });

  const strategies = (strategiesQuery.data ?? []) as Array<{
    id: string;
    kind: string;
    name: string;
    description: string;
    enabled: boolean;
    config?: Record<string, unknown> | null;
  }>;

  const externalStatus = (config?: Record<string, unknown> | null) => {
    if (!config?.mcpId || !config?.searchToolName) return 'Aguardando instalação ao ativar';
    return `MCP conectado (${String(config.mcpName ?? 'MemPalace')})`;
  };

  return (
    <div style={listStyle}>
      {strategiesQuery.isLoading && <InlineStatus>Carregando estratégias de retenção e integrações externas disponíveis.</InlineStatus>}
      {strategiesQuery.isError && <InlineStatus tone="error">Não foi possível carregar estratégias. As memórias existentes não foram alteradas.</InlineStatus>}
      {!strategiesQuery.isLoading && !strategiesQuery.isError && strategies.length === 0 && (
        <EmptyState
          icon={Brain}
          title="Estratégias ainda não configuradas"
          description="Quando uma estratégia existir, este painel permitirá ativar retenção local ou integração externa por MCP."
        />
      )}
      {strategies.map((s) => (
        <div key={s.id} style={{ ...rowStyle, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{s.name}</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>{s.description}</div>
            <div style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', marginTop: 2, fontFamily: 'var(--lk-ff-mono)' }}>{s.kind}</div>
            {s.kind === 'external-mcp' && (
              <div style={{ fontSize: 10.5, color: s.enabled ? 'var(--lk-ok)' : 'var(--lk-fg-4)', marginTop: 4 }}>
                {s.enabled ? externalStatus(s.config) : 'Desativada — memórias locais continuam disponíveis'}
              </div>
            )}
          </div>
          <Button
            size="sm"
            variant={s.enabled ? 'primary' : undefined}
            onClick={() => updateMutation.mutate({ id: s.id, enabled: !s.enabled })}
            disabled={updateMutation.isPending}
          >
            {s.enabled ? 'Ativa' : 'Inativa'}
          </Button>
        </div>
      ))}
      {updateMutation.isError && (
        <InlineStatus tone="error" compact style={{ marginTop: 8 }}>
          {updateMutation.error?.message ?? 'Não foi possível atualizar a estratégia.'}
        </InlineStatus>
      )}
    </div>
  );
}
