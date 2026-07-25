import { Plug } from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import {
  consoleBodyStyle,
  consoleMainStyle,
  consolePanelContentStyle,
  consolePanelStyle,
  consoleTabSectionsCss,
  consoleViewRootStyle,
} from '@/client/lilka/features/console/consoleViewLayout';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';

type ServerTransport = 'stdio' | 'streamable-http' | 'sse';
type ConnectStatus = 'idle' | 'connecting' | 'connected' | 'error' | 'disconnected';
type ServerStatus = { status: ConnectStatus; lastError: string | null };

type McpServer = {
  id: string;
  name: string;
  transport: ServerTransport;
  command?: string | null;
  args?: string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
  tools?: Array<{ id: string; name: string; description: string }>;
  isProjectShadow?: boolean;
  originCapabilityId?: string | null;
  originProjectId?: string | null;
};

function isMcpConnected(mcp: McpServer): boolean {
  return (mcp.tools?.length ?? 0) > 0;
}

type McpDraft = {
  name: string;
  command: string;
  args: string;
  env: string;
};

const emptyDraft = (): McpDraft => ({
  name: '',
  command: '',
  args: '',
  env: '',
});

const sectionBodyStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const labelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const labelTextStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
};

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

function formatArgs(args: string[] | null | undefined): string {
  return (args ?? []).join(', ');
}

function formatEnv(envData: Record<string, string> | null | undefined): string {
  return Object.entries(envData ?? {})
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
}

function draftFromServer(mcp: McpServer): McpDraft {
  return {
    name: mcp.name,
    command: mcp.command ?? '',
    args: formatArgs(mcp.args),
    env: formatEnv(mcp.envData),
  };
}

function endpointLabel(mcp: McpServer): string {
  return [mcp.command, ...(mcp.args ?? [])].filter(Boolean).join(' ') || 'Comando não configurado';
}

/**
 * McpView — first-class Console CRUD surface for Model Context Protocol servers.
 */
export function McpView() {
  const { consoleListSidebarHidden } = useWorkspaceChrome();
  const utils = trpc.useUtils();
  const mcpsQuery = trpc.mcpRouter.queryMcps.useQuery();
  const servers = (mcpsQuery.data ?? []) as unknown as McpServer[];

  const [statuses, setStatuses] = useState<Record<string, ServerStatus>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<McpDraft>(emptyDraft());
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<McpServer | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [showProjectShadowOnly, setShowProjectShadowOnly] = useState(false);

  const selected = useMemo(() => servers.find((item) => item.id === selectedId) ?? null, [selectedId, servers]);

  useEffect(() => {
    if (selectedId || isCreating) return;
    const first = servers[0];
    if (first) {
      setSelectedId(first.id);
      setDraft(draftFromServer(first));
    }
  }, [isCreating, selectedId, servers]);

  useEffect(() => {
    if (!selected || isCreating) return;
    setDraft(draftFromServer(selected));
  }, [isCreating, selected]);

  const createMutation = trpc.mcpRouter.createMcp.useMutation({
    onSuccess: () => {
      void utils.mcpRouter.queryMcps.invalidate();
    },
  });

  const updateMutation = trpc.mcpRouter.updateMcp.useMutation({
    onSuccess: () => {
      void utils.mcpRouter.queryMcps.invalidate();
    },
  });

  const connectMutation = trpc.mcpRouter.connectMcp.useMutation({
    onSuccess: (data: unknown) => {
      const mcp = data as McpServer;
      setStatuses((prev) => ({
        ...prev,
        [mcp.id]: { status: 'connected', lastError: null },
      }));
      void utils.mcpRouter.queryMcps.invalidate();
    },
    onError: (err, variables) => {
      setStatuses((prev) => ({
        ...prev,
        [variables.id as string]: { status: 'error', lastError: err.message || 'Falha ao conectar' },
      }));
    },
  });

  const disconnectMutation = trpc.mcpRouter.disconnectMcp.useMutation({
    onSuccess: (data: unknown) => {
      const mcp = data as McpServer;
      setStatuses((prev) => ({
        ...prev,
        [mcp.id]: { status: 'disconnected', lastError: null },
      }));
      void utils.mcpRouter.queryMcps.invalidate();
    },
  });

  const deleteMutation = trpc.mcpRouter.deleteMcp.useMutation({
    onSuccess: async (_, variables) => {
      await utils.mcpRouter.queryMcps.invalidate();
      setPendingDelete(null);
      setDeleteError(null);
      setStatusMessage('Servidor MCP excluído.');
      if (selectedId === variables.id) {
        setSelectedId(null);
        setDraft(emptyDraft());
      }
    },
    onError: (err) => setDeleteError(err.message || 'Falha ao excluir servidor MCP.'),
  });

  const filteredServers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return servers.filter((item) => {
      if (showProjectShadowOnly && !item.isProjectShadow) return false;
      if (!term) return true;
      return `${item.name} ${item.transport} ${endpointLabel(item)}`.toLowerCase().includes(term);
    });
  }, [search, servers, showProjectShadowOnly]);

  const isSaving = createMutation.isPending || updateMutation.isPending;
  const isConnecting = connectMutation.isPending || disconnectMutation.isPending;
  const canSave = draft.name.trim().length > 0 && draft.command.trim().length > 0 && !isSaving;

  const selectServer = (mcp: McpServer) => {
    setSelectedId(mcp.id);
    setDraft(draftFromServer(mcp));
    setIsCreating(false);
    setFormError(null);
    setStatusMessage(null);
  };

  const startCreate = () => {
    setSelectedId(null);
    setDraft(emptyDraft());
    setIsCreating(true);
    setFormError(null);
    setStatusMessage(null);
  };

  const save = async () => {
    const name = draft.name.trim();
    const command = draft.command.trim();
    if (!name || !command) return;

    setFormError(null);
    setStatusMessage(null);

    const payload = {
      name,
      transport: 'stdio' as const,
      command,
      args: parseArgs(draft.args),
      url: undefined,
      envData: parseEnv(draft.env),
    };

    try {
      const result = (isCreating || !selected
        ? await createMutation.mutateAsync(payload)
        : await updateMutation.mutateAsync({ id: selected.id, ...payload })) as unknown as McpServer;
      setSelectedId(result.id);
      setDraft(draftFromServer(result));
      setIsCreating(false);
      setStatusMessage('Servidor MCP salvo.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  const connect = async () => {
    if (!selected) return;
    setFormError(null);
    setStatusMessage(null);
    try {
      await connectMutation.mutateAsync({ id: selected.id });
      setStatusMessage('Servidor MCP conectado.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  const disconnect = async () => {
    if (!selected) return;
    setFormError(null);
    setStatusMessage(null);
    try {
      await disconnectMutation.mutateAsync({ id: selected.id });
      setStatusMessage('Servidor MCP desconectado.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section style={consoleViewRootStyle} aria-label="MCP">
      <div style={consoleBodyStyle}>
        {!consoleListSidebarHidden ? (
          <WorkspaceSidebar
            title={`MCP · ${servers.length}`}
            icon="Web"
            ariaLabel="MCP servers"
            minWidth={240}
            maxWidth={400}
            hideCollapseToggle
            headerAccessory={
              <Button variant="ghost" size="sm" iconOnly onClick={startCreate} aria-label="New MCP server" style={{ height: 28, width: 28 }}>
                <Icon name="Plus" size="sm" />
              </Button>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
              <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0 }}>
                {statusMessage ? (
                  <InlineStatus tone="success" compact>
                    {statusMessage}
                  </InlineStatus>
                ) : null}
                <div style={{ position: 'relative' }}>
                  <Icon
                    name="Search"
                    size="sm"
                    style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }}
                  />
                  <input
                    aria-label="Search MCP servers"
                    placeholder="Search MCP..."
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    style={{ ...inputStyle, paddingLeft: 28 }}
                  />
                </div>
                <Toggle on={showProjectShadowOnly} onChange={setShowProjectShadowOnly} label="Project only" ariaLabel="Show project MCP servers only" />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', padding: '0 10px 12px', gap: 6, flex: 1, minHeight: 0, overflowY: 'auto' }}>
                {filteredServers.map((mcp) => {
                  const active = !isCreating && mcp.id === selectedId;
                  const status = statuses[mcp.id]?.status ?? (isMcpConnected(mcp) ? 'connected' : 'idle');
                  return (
                    <button
                      key={mcp.id}
                      type="button"
                      onClick={() => selectServer(mcp)}
                      aria-current={active ? 'page' : undefined}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 12,
                        padding: '10px 12px',
                        borderRadius: 8,
                        border: `1px solid ${active ? 'var(--lk-border)' : 'transparent'}`,
                        background: active ? 'var(--lk-panel)' : 'transparent',
                        boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                        textAlign: 'left',
                        cursor: 'pointer',
                        width: '100%',
                      }}
                    >
                      <Icon name="Web" size="sm" style={{ marginTop: 2, flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 500,
                            fontSize: 13,
                            lineHeight: 1.35,
                            color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {mcp.name}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <div
                            className="lk-mono"
                            style={{
                              fontSize: 11.5,
                              lineHeight: 1.35,
                              color: 'var(--lk-fg-3)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {endpointLabel(mcp)} · {status === 'idle' ? 'não testado' : status}
                          </div>
                          {mcp.isProjectShadow ? <Chip tone="accent">Projeto</Chip> : null}
                        </div>
                      </div>
                    </button>
                  );
                })}
                {mcpsQuery.isLoading ? <InlineStatus compact>Carregando servidores MCP e ferramentas descobertas.</InlineStatus> : null}
                {mcpsQuery.isError ? (
                  <InlineStatus tone="error" compact>
                    Não foi possível carregar servidores MCP. Verifique o serviço local antes de conectar ou editar.
                  </InlineStatus>
                ) : null}
                {filteredServers.length === 0 && !mcpsQuery.isLoading && !mcpsQuery.isError && (
                  <InlineStatus compact>
                    {servers.length === 0
                      ? 'Cadastre um servidor stdio para expor ferramentas ao workspace.'
                      : 'A busca não encontrou servidores. Limpe o filtro para voltar à lista.'}
                  </InlineStatus>
                )}
              </div>
            </div>
          </WorkspaceSidebar>
        ) : null}

        <main style={consoleMainStyle} aria-label="MCP configuration">
          <div style={consolePanelStyle} role="tabpanel">
            {isCreating || selected ? (
              <div className="lk-console-tab-sections" style={consolePanelContentStyle}>
                <style>{consoleTabSectionsCss}</style>
                <CollapsibleCard
                  defaultExpanded
                  title={isCreating ? 'Novo servidor MCP' : 'Configuração'}
                  subtitle="Nome, comando e argumentos do processo stdio"
                  right={selected ? <ConnectionChip status={statuses[selected.id]?.status ?? (isMcpConnected(selected) ? 'connected' : 'idle')} /> : undefined}
                >
                  <div style={sectionBodyStyle}>
                    <label style={labelStyle}>
                      <span style={labelTextStyle}>Nome</span>
                      <input
                        value={draft.name}
                        onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
                        placeholder="github"
                        style={inputStyle}
                      />
                    </label>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
                      <label style={labelStyle}>
                        <span style={labelTextStyle}>Comando</span>
                        <input
                          value={draft.command}
                          onChange={(event) => setDraft((current) => ({ ...current, command: event.target.value }))}
                          placeholder="npx"
                          style={inputStyle}
                        />
                      </label>
                      <label style={labelStyle}>
                        <span style={labelTextStyle}>Argumentos</span>
                        <input
                          value={draft.args}
                          onChange={(event) => setDraft((current) => ({ ...current, args: event.target.value }))}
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
                        onChange={(event) => setDraft((current) => ({ ...current, env: event.target.value }))}
                        placeholder="GITHUB_TOKEN=ghp_..."
                        rows={4}
                        style={{ ...inputStyle, height: 'auto', padding: '8px 10px', resize: 'vertical', fontFamily: 'var(--lk-ff-mono)' }}
                      />
                    </label>

                    {selected && statuses[selected.id]?.lastError ? (
                      <div style={{ padding: '8px 10px', border: '1px solid var(--lk-divider)', borderRadius: 8, background: 'var(--lk-bg-2)' }}>
                        <button
                          type="button"
                          onClick={() => setExpanded((current) => (current === selected.id ? null : selected.id) as string | null)}
                          aria-expanded={expanded === selected.id}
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
                          <Icon name="ChevR" size="sm" style={{ transform: expanded === selected.id ? 'rotate(90deg)' : undefined }} />
                          {expanded === selected.id ? 'Esconder log' : 'Falha ao conectar - ver log'}
                        </button>
                        {expanded === selected.id ? (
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
                            {statuses[selected.id]?.lastError}
                          </pre>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </CollapsibleCard>

                <CollapsibleCard defaultExpanded title="Ações" subtitle="Salvar, conectar e excluir">
                  <div style={sectionBodyStyle}>
                    {formError && (
                      <InlineStatus tone="error" compact>
                        {formError}
                      </InlineStatus>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      {selected ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<Icon name="Trash" size="sm" />}
                          disabled={deleteMutation.isPending || isSaving}
                          onClick={() => {
                            setPendingDelete(selected);
                            setDeleteError(null);
                          }}
                        >
                          Excluir
                        </Button>
                      ) : (
                        <div />
                      )}
                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {selected ? (
                          isMcpConnected(selected) ? (
                            <Button variant="ghost" size="sm" disabled={isConnecting || isSaving} onClick={disconnect}>
                              {disconnectMutation.isPending ? 'Desconectando...' : 'Desconectar'}
                            </Button>
                          ) : (
                            <Button variant="ghost" size="sm" disabled={isConnecting || isSaving} onClick={connect}>
                              {connectMutation.isPending ? 'Conectando...' : 'Conectar'}
                            </Button>
                          )
                        ) : null}
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isSaving}
                          onClick={() => {
                            if (selected) selectServer(selected);
                            else startCreate();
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
              </div>
            ) : (
              <div style={{ ...consolePanelContentStyle, flex: 1, display: 'grid', placeItems: 'center' }}>
                <EmptyState
                  icon={Plug}
                  title="Configure an MCP server"
                  description="MCP servers add local tools to the workspace. Create a stdio server or select an existing one to review command, args and environment."
                  actions={[{ label: 'New MCP server', variant: 'primary', onClick: startCreate }]}
                />
              </div>
            )}
          </div>
        </main>
      </div>

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Excluir servidor MCP?"
        message={pendingDelete ? `Isso remove "${pendingDelete.name}" das configurações do workspace.` : ''}
        confirmLabel="Excluir"
        variant="danger"
        isPending={deleteMutation.isPending}
        errorMessage={deleteError}
        onCancel={() => {
          if (deleteMutation.isPending) return;
          setPendingDelete(null);
          setDeleteError(null);
        }}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteMutation.mutate({ id: pendingDelete.id });
        }}
      />
    </section>
  );
}

function ConnectionChip({ status }: { status: ConnectStatus }) {
  const tone = status === 'connected' ? 'ok' : status === 'error' ? 'err' : status === 'connecting' ? 'run' : 'default';
  const label = status === 'idle' ? 'não testado' : status;
  return <Chip tone={tone}>{label}</Chip>;
}
