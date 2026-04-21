import { useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { Button } from '../../../components/atoms/Button/index.js';
import { Chip } from '../../../components/atoms/Chip/index.js';
import { Icon } from '../../../components/atoms/Icon/index.js';
import { inputStyle } from '../../../components/molecules/inputStyle.js';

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

type ConnectStatus = 'idle' | 'connecting' | 'connected' | 'error' | 'disconnected';
type ServerStatus = { status: ConnectStatus; lastError: string | null };

/**
 * McpTab — persists servers via `mcpRouter.createMcp/updateMcp/deleteMcp`.
 * Replaces an earlier `localStorage` stub. Per-server state is derived from
 * the most recent mutation response (success/error). Errors render inline
 * with an expandable panel (no modal) per the team UX decision.
 */
export function McpTab() {
  const mcps = trpc.mcpRouter.queryMcps.useQuery();
  const utils = trpc.useUtils();

  const [statuses, setStatuses] = useState<Record<string, ServerStatus>>({});
  const [expanded, setExpanded] = useState<string | null>(null);

  const createMutation = trpc.mcpRouter.createMcp.useMutation({
    onSuccess: (result) => {
      if (result?.mcp) {
        setStatuses((prev) => ({
          ...prev,
          [result.mcp.id]: result.connect.success
            ? { status: 'connected', lastError: null }
            : { status: 'error', lastError: result.connect.error ?? 'Falha ao conectar' },
        }));
      }
      void utils.mcpRouter.queryMcps.invalidate();
    },
  });
  const deleteMutation = trpc.mcpRouter.deleteMcp.useMutation({
    onSuccess: () => {
      void utils.mcpRouter.queryMcps.invalidate();
    },
  });

  const [isAdding, setIsAdding] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftCommand, setDraftCommand] = useState('');
  const [draftArgs, setDraftArgs] = useState('');
  const [draftEnv, setDraftEnv] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const resetForm = () => {
    setDraftName('');
    setDraftCommand('');
    setDraftArgs('');
    setDraftEnv('');
    setCreateError(null);
  };

  const cancel = () => {
    resetForm();
    setIsAdding(false);
  };

  const save = async () => {
    const name = draftName.trim();
    const command = draftCommand.trim();
    if (!name || !command) return;
    setCreateError(null);
    try {
      const payload = {
        name,
        transport: 'stdio' as const,
        command,
        args: parseArgs(draftArgs),
        envData: parseEnv(draftEnv),
      };
      const result = await createMutation.mutateAsync(payload);
      if (!result.connect.success) {
        setCreateError(result.connect.error ?? 'Servidor salvo, mas não conectou.');
      }
      cancel();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setCreateError(message);
    }
  };

  const remove = (id: string) => {
    deleteMutation.mutate({ id });
  };

  const servers = mcps.data ?? [];
  const nothing = servers.length === 0 && !mcps.isLoading;
  const canSave = draftName.trim().length > 0 && draftCommand.trim().length > 0 && !createMutation.isPending;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>MCP Servers</div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Extensões Model Context Protocol conectadas a este workspace.</div>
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
          {createError && (
            <div style={{ fontSize: 11.5, color: 'var(--lk-err)' }}>{createError}</div>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Button variant="ghost" size="sm" onClick={cancel}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" onClick={save} disabled={!canSave}>
              {createMutation.isPending ? 'Conectando…' : 'Salvar'}
            </Button>
          </div>
        </div>
      ) : null}

      {servers.map((mcp) => {
        const state = statuses[mcp.id];
        const status: ConnectStatus = state?.status ?? 'idle';
        const chipTone = status === 'connected' ? 'ok' : status === 'error' ? 'err' : status === 'connecting' ? 'run' : 'default';
        const chipLabel = status === 'idle' ? 'não testado' : status;
        return (
          <div
            key={mcp.id}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: '10px 12px',
              background: 'var(--lk-bg-2)',
              border: '1px solid var(--lk-border)',
              borderRadius: 'var(--lk-r-sm)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Icon name="Web" size="sm" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 500 }}>{mcp.name}</div>
                <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                  {mcp.transport}
                  {mcp.command ? ` · ${mcp.command}` : ''}
                  {mcp.args && mcp.args.length > 0 ? ` ${mcp.args.join(' ')}` : ''}
                </div>
              </div>
              <Chip tone={chipTone}>{chipLabel}</Chip>
              <Button variant="ghost" size="sm" iconOnly aria-label="Remover" onClick={() => remove(mcp.id)} disabled={deleteMutation.isPending}>
                <Icon name="Trash" size="sm" />
              </Button>
            </div>
            {state?.lastError && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  padding: '6px 8px',
                  background: 'var(--lk-bg)',
                  border: '1px solid var(--lk-divider)',
                  borderRadius: 'var(--lk-r-xs)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => (prev === mcp.id ? null : mcp.id))}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    border: 0,
                    background: 'transparent',
                    padding: 0,
                    cursor: 'pointer',
                    color: 'var(--lk-err)',
                    fontSize: 11,
                    fontFamily: 'inherit',
                  }}
                  aria-expanded={expanded === mcp.id}
                >
                  <Icon name="ChevR" size="sm" style={{ transform: expanded === mcp.id ? 'rotate(90deg)' : undefined }} />
                  {expanded === mcp.id ? 'Esconder log' : 'Falha ao conectar — ver log'}
                </button>
                {expanded === mcp.id && (
                  <pre
                    style={{
                      margin: 0,
                      padding: 6,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      fontSize: 10.5,
                      color: 'var(--lk-fg-3)',
                      fontFamily: 'var(--lk-ff-mono)',
                    }}
                  >
                    {state.lastError}
                  </pre>
                )}
              </div>
            )}
          </div>
        );
      })}

      {mcps.isLoading ? <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando…</div> : null}
      {nothing ? <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhum servidor MCP conectado.</div> : null}
    </div>
  );
}
