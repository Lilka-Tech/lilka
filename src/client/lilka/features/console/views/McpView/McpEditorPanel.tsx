import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { consoleLabelStyle, consoleSectionBodyStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { trpc } from '@/client/lilka/service';

type McpServer = {
  id: string;
  name: string;
  transport: 'stdio' | 'streamable-http' | 'sse';
  command?: string | null;
  args?: string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
  tools?: Array<{ id: string; name: string; description: string }>;
  connectionStatus?: 'connected' | 'disconnected';
  isProjectShadow?: boolean;
  originCapabilityId?: string | null;
  originProjectId?: string | null;
};

type ConnectStatus = 'idle' | 'connecting' | 'connected' | 'error' | 'disconnected';

type McpDraft = { name: string; command: string; args: string; env: string };

const emptyDraft = (): McpDraft => ({ name: '', command: '', args: '', env: '' });

function isMcpConnected(mcp: McpServer): boolean {
  return mcp.connectionStatus === 'connected';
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
    result[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return result;
}

function formatArgs(args: string[] | null | undefined): string {
  return (args ?? []).join(', ');
}

function formatEnv(envData: Record<string, string> | null | undefined): string {
  return Object.entries(envData ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

function draftFromServer(mcp: McpServer): McpDraft {
  return { name: mcp.name, command: mcp.command ?? '', args: formatArgs(mcp.args), env: formatEnv(mcp.envData) };
}

const sectionBodyStyle = consoleSectionBodyStyle;
const labelStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 };
const labelTextStyle = consoleLabelStyle;

export interface McpEditorPanelProps {
  server: McpServer | null;
  isCreating: boolean;
  onCreated: (id: string) => void;
  onDeleted: () => void;
}

export function McpEditorPanel({ server, isCreating, onCreated, onDeleted }: McpEditorPanelProps) {
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState<McpDraft>(server ? draftFromServer(server) : emptyDraft());
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, { status: ConnectStatus; lastError: string | null }>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<McpServer | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (server && !isCreating) setDraft(draftFromServer(server));
    else if (isCreating) setDraft(emptyDraft());
  }, [server, isCreating]);

  const createMutation = trpc.mcpRouter.createMcp.useMutation({ onSuccess: () => void utils.mcpRouter.queryMcps.invalidate() });
  const updateMutation = trpc.mcpRouter.updateMcp.useMutation({ onSuccess: () => void utils.mcpRouter.queryMcps.invalidate() });
  const connectMutation = trpc.mcpRouter.connectMcp.useMutation({
    onSuccess: (data: unknown) => {
      const mcp = data as McpServer;
      setStatuses((prev) => ({ ...prev, [mcp.id]: { status: 'connected', lastError: null } }));
      void utils.mcpRouter.queryMcps.invalidate();
    },
    onError: (err, variables) => {
      setStatuses((prev) => ({ ...prev, [variables.id as string]: { status: 'error', lastError: err.message || 'Falha ao conectar' } }));
    },
  });
  const disconnectMutation = trpc.mcpRouter.disconnectMcp.useMutation({
    onSuccess: (data: unknown) => {
      const mcp = data as McpServer;
      setStatuses((prev) => ({ ...prev, [mcp.id]: { status: 'disconnected', lastError: null } }));
      void utils.mcpRouter.queryMcps.invalidate();
    },
  });
  const deleteMutation = trpc.mcpRouter.deleteMcp.useMutation({
    onSuccess: async () => {
      await utils.mcpRouter.queryMcps.invalidate();
      setPendingDelete(null);
      setDeleteError(null);
      onDeleted();
    },
    onError: (err) => setDeleteError(err.message || 'Falha ao excluir servidor MCP.'),
  });

  const isSaving = createMutation.isPending || updateMutation.isPending;
  const isConnecting = connectMutation.isPending || disconnectMutation.isPending;
  const canSave = draft.name.trim().length > 0 && draft.command.trim().length > 0 && !isSaving;

  const save = async () => {
    const name = draft.name.trim();
    const command = draft.command.trim();
    if (!name || !command) return;
    setFormError(null);
    setStatusMessage(null);

    const payload = { name, transport: 'stdio' as const, command, args: parseArgs(draft.args), url: undefined, envData: parseEnv(draft.env) };
    try {
      const result = (isCreating || !server
        ? await createMutation.mutateAsync(payload)
        : await updateMutation.mutateAsync({ id: server.id, ...payload })) as unknown as McpServer;
      onCreated(result.id);
      setStatusMessage('Servidor MCP salvo.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  const connect = async () => {
    if (!server) return;
    setFormError(null);
    setStatusMessage(null);
    try {
      await connectMutation.mutateAsync({ id: server.id });
      setStatusMessage('Servidor MCP conectado.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  const disconnect = async () => {
    if (!server) return;
    setFormError(null);
    setStatusMessage(null);
    try {
      await disconnectMutation.mutateAsync({ id: server.id });
      setStatusMessage('Servidor MCP desconectado.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  const serverStatus: ConnectStatus = server
    ? isMcpConnected(server)
      ? 'connected'
      : statuses[server.id]?.status === 'error'
        ? 'error'
        : 'disconnected'
    : 'idle';

  return (
    <>
      {statusMessage && (
        <InlineStatus tone="success" compact>
          {statusMessage}
        </InlineStatus>
      )}

      <CollapsibleCard
        defaultExpanded
        title={isCreating ? 'Novo servidor MCP' : 'Configuração'}
        subtitle="Nome, comando e argumentos do processo stdio"
        right={server ? <ConnectionChip status={serverStatus} /> : undefined}
      >
        <div style={sectionBodyStyle}>
          <label style={labelStyle}>
            <span style={labelTextStyle}>Nome</span>
            <input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="github" style={inputStyle} />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
            <label style={labelStyle}>
              <span style={labelTextStyle}>Comando</span>
              <input value={draft.command} onChange={(e) => setDraft((d) => ({ ...d, command: e.target.value }))} placeholder="npx" style={inputStyle} />
            </label>
            <label style={labelStyle}>
              <span style={labelTextStyle}>Argumentos</span>
              <input
                value={draft.args}
                onChange={(e) => setDraft((d) => ({ ...d, args: e.target.value }))}
                placeholder="-y, @modelcontextprotocol/server-github"
                style={inputStyle}
              />
            </label>
          </div>
        </div>
      </CollapsibleCard>

      <CollapsibleCard defaultExpanded={false} title="Variáveis de ambiente" subtitle="Credenciais e configuração passada ao processo">
        <div style={sectionBodyStyle}>
          <label style={labelStyle}>
            <span style={labelTextStyle}>Variáveis de ambiente</span>
            <textarea
              value={draft.env}
              onChange={(e) => setDraft((d) => ({ ...d, env: e.target.value }))}
              placeholder="GITHUB_TOKEN=ghp_..."
              rows={4}
              style={{ ...inputStyle, height: 'auto', padding: '8px 10px', resize: 'vertical', fontFamily: 'var(--lk-ff-mono)' }}
            />
          </label>
          {server && statuses[server.id]?.lastError && (
            <div style={{ padding: '8px 10px', border: '1px solid var(--lk-divider)', borderRadius: 8, background: 'var(--lk-bg-2)' }}>
              <button
                type="button"
                onClick={() => setExpanded((c) => (c === server.id ? null : server.id))}
                aria-expanded={expanded === server?.id}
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
              >
                <Icon name="ChevR" size="sm" style={{ transform: expanded === server.id ? 'rotate(90deg)' : undefined }} />
                {expanded === server.id ? 'Esconder log' : 'Falha ao conectar - ver log'}
              </button>
              {expanded === server.id && (
                <pre
                  style={{
                    margin: '8px 0 0',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    fontSize: 10.5,
                    color: 'var(--lk-fg-3)',
                    fontFamily: 'var(--lk-ff-mono)',
                  }}
                >
                  {statuses[server.id]?.lastError}
                </pre>
              )}
            </div>
          )}
        </div>
      </CollapsibleCard>

      {server?.tools && server.tools.length > 0 && (
        <CollapsibleCard defaultExpanded title="Tools" subtitle={`${server.tools.length} ferramentas descobertas`}>
          <div style={sectionBodyStyle}>
            {server.tools.map((tool) => (
              <div key={tool.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--lk-border)' }}>
                <Icon name="Tool" size="sm" style={{ marginTop: 2, flexShrink: 0, color: 'var(--lk-fg-3)' }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{tool.name}</div>
                  {tool.description && <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>{tool.description}</div>}
                </div>
              </div>
            ))}
          </div>
        </CollapsibleCard>
      )}

      <CollapsibleCard defaultExpanded title="Ações" subtitle="Salvar, conectar e excluir">
        <div style={sectionBodyStyle}>
          {formError && (
            <InlineStatus tone="error" compact>
              {formError}
            </InlineStatus>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            {server ? (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Icon name="Trash" size="sm" />}
                disabled={deleteMutation.isPending || isSaving}
                onClick={() => {
                  setPendingDelete(server);
                  setDeleteError(null);
                }}
              >
                Excluir
              </Button>
            ) : (
              <div />
            )}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {server &&
                (isMcpConnected(server) ? (
                  <Button variant="ghost" size="sm" disabled={isConnecting || isSaving} onClick={disconnect}>
                    {disconnectMutation.isPending ? 'Desconectando...' : 'Desconectar'}
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" disabled={isConnecting || isSaving} onClick={connect}>
                    {connectMutation.isPending ? 'Conectando...' : 'Conectar'}
                  </Button>
                ))}
              <Button
                variant="ghost"
                size="sm"
                disabled={isSaving}
                onClick={() => {
                  if (server) setDraft(draftFromServer(server));
                  else setDraft(emptyDraft());
                }}
              >
                Descartar
              </Button>
              <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={!canSave} onClick={save}>
                {isSaving ? 'Salvando...' : 'Salvar'}
              </Button>
            </div>
          </div>
        </div>
      </CollapsibleCard>

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Excluir servidor MCP?"
        message={pendingDelete ? `Isso remove "${pendingDelete.name}" das configurações do workspace.` : ''}
        confirmLabel="Excluir"
        variant="danger"
        isPending={deleteMutation.isPending}
        errorMessage={deleteError}
        onCancel={() => {
          if (!deleteMutation.isPending) {
            setPendingDelete(null);
            setDeleteError(null);
          }
        }}
        onConfirm={() => {
          if (pendingDelete) deleteMutation.mutate({ id: pendingDelete.id });
        }}
      />
    </>
  );
}

function ConnectionChip({ status }: { status: ConnectStatus }) {
  const tone = status === 'connected' ? 'ok' : status === 'error' ? 'err' : status === 'connecting' ? 'run' : 'default';
  const label = status === 'idle' ? 'não testado' : status;
  return <Chip tone={tone}>{label}</Chip>;
}
