import { useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { Button } from '../../../components/atoms/Button/index.js';
import { Chip } from '../../../components/atoms/Chip/index.js';
import { Icon } from '../../../components/atoms/Icon/index.js';
import { inputStyle } from '../../../components/molecules/inputStyle.js';

// TODO: persistência de servidores MCP via backend — trocar o stub em localStorage
// pelo fluxo `mcpRouter.createMcp` quando a UX de conexão/erro for definida.
const MCP_STORAGE_KEY = 'lilka.mcp.servers';

interface LocalMcpServer {
  id: string;
  name: string;
  transport: 'stdio';
  command: string;
  args: string[];
  envData: Record<string, string>;
}

function readLocalServers(): LocalMcpServer[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(MCP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalMcpServer[]) : [];
  } catch {
    return [];
  }
}

function writeLocalServers(servers: LocalMcpServer[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(MCP_STORAGE_KEY, JSON.stringify(servers));
}

function parseArgs(raw: string): string[] {
  return raw
    .split(',')
    .map((a) => a.trim())
    .filter((a) => a.length > 0);
}

function parseEnv(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

export function McpTab() {
  const mcps = trpc.mcpRouter.queryMcps.useQuery();
  const [localServers, setLocalServers] = useState<LocalMcpServer[]>(() => readLocalServers());

  const [isAdding, setIsAdding] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftCommand, setDraftCommand] = useState('');
  const [draftArgs, setDraftArgs] = useState('');
  const [draftEnv, setDraftEnv] = useState('');

  const resetForm = () => {
    setDraftName('');
    setDraftCommand('');
    setDraftArgs('');
    setDraftEnv('');
  };

  const cancel = () => {
    resetForm();
    setIsAdding(false);
  };

  const save = () => {
    const name = draftName.trim();
    const command = draftCommand.trim();
    if (!name || !command) return;
    const entry: LocalMcpServer = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `local-${Date.now()}`,
      name,
      transport: 'stdio',
      command,
      args: parseArgs(draftArgs),
      envData: parseEnv(draftEnv),
    };
    const next = [...localServers, entry];
    setLocalServers(next);
    writeLocalServers(next);
    cancel();
  };

  const remote = mcps.data ?? [];
  const nothing = remote.length === 0 && localServers.length === 0 && !mcps.isLoading;
  const canSave = draftName.trim().length > 0 && draftCommand.trim().length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>MCP Servers</div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Extensões Model Context Protocol conectadas.</div>
        </div>
        {!isAdding ? (
          <Button variant="default" size="sm" onClick={() => setIsAdding(true)} leftIcon={<Icon name="Plus" size="sm" />}>
            Adicionar servidor
          </Button>
        ) : null}
      </div>

      {isAdding ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: 12,
            background: 'var(--lk-bg-2)',
            border: '1px solid var(--lk-border)',
            borderRadius: 'var(--lk-r-sm)',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>name</span>
            <input type="text" value={draftName} onChange={(e) => setDraftName(e.target.value)} placeholder="github" style={inputStyle} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>command</span>
            <input type="text" value={draftCommand} onChange={(e) => setDraftCommand(e.target.value)} placeholder="npx" style={inputStyle} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>args (separados por vírgula)</span>
            <input
              type="text"
              value={draftArgs}
              onChange={(e) => setDraftArgs(e.target.value)}
              placeholder="-y, @modelcontextprotocol/server-github"
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>env (um KEY=value por linha)</span>
            <textarea
              value={draftEnv}
              onChange={(e) => setDraftEnv(e.target.value)}
              placeholder={'GITHUB_TOKEN=ghp_...'}
              rows={3}
              style={{ ...inputStyle, height: 'auto', padding: '8px 10px', resize: 'vertical', fontFamily: 'var(--lk-ff-mono)' }}
            />
          </label>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Button variant="ghost" size="sm" onClick={cancel}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" onClick={save} disabled={!canSave}>
              Salvar
            </Button>
          </div>
        </div>
      ) : null}

      {remote.map((mcp) => (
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

      {localServers.map((mcp) => (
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
              {mcp.transport} · {mcp.command}
              {mcp.args.length > 0 ? ` ${mcp.args.join(' ')}` : ''}
            </div>
          </div>
          <Chip tone="default">local</Chip>
        </div>
      ))}

      {mcps.isLoading ? <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando…</div> : null}
      {nothing ? <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhum servidor MCP conectado.</div> : null}
    </div>
  );
}
