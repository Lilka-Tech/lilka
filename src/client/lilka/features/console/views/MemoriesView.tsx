// @ts-nocheck
import { Brain } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const headerStyle: CSSProperties = { padding: '18px 22px 14px', borderBottom: '1px solid var(--lk-border)', display: 'flex', alignItems: 'center', gap: 10 };
const tabsStyle: CSSProperties = { display: 'flex', gap: 2, padding: '8px 22px', borderBottom: '1px solid var(--lk-border)', background: 'var(--lk-bg-2)' };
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

export function MemoriesView() {
  const [tab, setTab] = useState<Tab>('memories');

  return (
    <section style={rootStyle} aria-label="Memories">
      <header style={headerStyle}>
        <Icon name="Prompt" size="md" />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 16, fontWeight: 650 }}>Memories</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 1 }}>Memórias persistentes e estratégias de retenção.</div>
        </div>
      </header>
      <div style={tabsStyle}>
        {(['memories', 'strategies'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            style={{
              padding: '4px 14px',
              borderRadius: 4,
              border: 0,
              background: tab === t ? 'var(--lk-panel)' : 'transparent',
              color: tab === t ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
              fontSize: 11.5,
              fontWeight: tab === t ? 600 : 500,
              cursor: 'pointer',
              boxShadow: tab === t ? 'var(--lk-sh-1)' : 'none',
            }}
          >
            {t === 'memories' ? 'Memórias' : 'Estratégias'}
          </button>
        ))}
      </div>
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
          Criar
        </Button>
      </div>
      <div style={listStyle}>
        {memoriesQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center', padding: 32 }}>Carregando…</div>}
        {!memoriesQuery.isLoading && memories.length === 0 && (
          <EmptyState icon={Brain} title="Nenhuma memória" description="Crie memórias para que agentes retenham contexto entre conversas." />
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
      {strategiesQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center', padding: 32 }}>Carregando…</div>}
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
        <div style={{ fontSize: 11.5, color: 'var(--lk-danger)', marginTop: 8 }}>
          {updateMutation.error?.message ?? 'Não foi possível atualizar a estratégia.'}
        </div>
      )}
    </div>
  );
}
