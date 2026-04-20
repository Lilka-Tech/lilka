import { trpc } from '@/client/lilka/service';
import { Chip } from '../../../components/atoms/Chip/index.js';
import { Icon } from '../../../components/atoms/Icon/index.js';

export function McpTab() {
  const mcps = trpc.mcpRouter.queryMcps.useQuery();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>MCP Servers</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Extensões Model Context Protocol conectadas.</div>
      </div>

      {(mcps.data ?? []).map((mcp) => (
        <div
          key={mcp.id}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 12px',
            background: 'var(--lk-bg-2)',
            border: '1px solid var(--lk-border)',
            borderRadius: 'var(--lk-r-sm)',
          }}
        >
          <Icon name="Web" size="sm" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>{mcp.name}</div>
            <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
              {mcp.transport ?? 'stdio'}
            </div>
          </div>
          <Chip tone="ok">conectado</Chip>
        </div>
      ))}

      {mcps.isLoading ? <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando…</div> : null}
      {(mcps.data ?? []).length === 0 && !mcps.isLoading ? <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhum servidor MCP conectado.</div> : null}
    </div>
  );
}
