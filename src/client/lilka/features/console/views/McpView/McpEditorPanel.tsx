import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { consoleLabelStyle, consoleSectionBodyStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

export type McpServer = {
  id: string;
  name: string;
  transport: 'stdio' | 'streamable-http';
  command?: string | null;
  args?: string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
  tools?: Array<{ id?: string; name: string; description: string }>;
  connectionStatus?: 'connected' | 'disconnected';
  isProjectShadow?: boolean;
  originCapabilityId?: string | null;
  originProjectId?: string | null;
};

type ConnectStatus = 'idle' | 'connecting' | 'connected' | 'error' | 'disconnected';

type McpDraft = { name: string; transport: 'stdio' | 'streamable-http'; url: string; command: string; args: string; env: string };

const emptyDraft = (): McpDraft => ({
  name: '',
  transport: 'stdio',
  url: '',
  command: '',
  args: '',
  env: '',
});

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
  return {
    name: mcp.name,
    transport: mcp.transport === 'stdio' ? 'stdio' : 'streamable-http',
    url: mcp.url ?? '',
    command: mcp.command ?? '',
    args: formatArgs(mcp.args),
    env: formatEnv(mcp.envData),
  };
}

const sectionBodyStyle = consoleSectionBodyStyle;
const labelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};
const labelTextStyle = consoleLabelStyle;

export interface McpEditorPanelProps {
  server: McpServer | null;
  isCreating: boolean;
  onCreated: (id: string) => void;
  onDeleted: () => void;
}

export function McpEditorPanel({ server, isCreating, onCreated, onDeleted }: McpEditorPanelProps) {
  const utils = trpc.useUtils();
  const invalidateCatalog = async () => {
    await Promise.all([
      utils.mcpRouter.queryMcps.invalidate(),
      utils.mcpRouter.queryMcpCatalog.invalidate(),
      ...(server ? [utils.mcpRouter.queryMcpById.invalidate({ id: server.id })] : []),
    ]);
  };
  const { data: securityPolicy } = trpc.mcpRouter.securityPolicyInfo.useQuery();
  const [commandError, setCommandError] = useState<string | null>(null);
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

  const createMutation = trpc.mcpRouter.createMcp.useMutation({
    onSuccess: () => void invalidateCatalog(),
  });
  const updateMutation = trpc.mcpRouter.updateMcp.useMutation({
    onSuccess: () => void invalidateCatalog(),
  });
  const connectMutation = trpc.mcpRouter.connectMcp.useMutation({
    onSuccess: (data: unknown) => {
      const mcp = data as McpServer;
      setStatuses((prev) => ({
        ...prev,
        [mcp.id]: { status: 'connected', lastError: null },
      }));
      void invalidateCatalog();
    },
    onError: (err, variables) => {
      setStatuses((prev) => ({
        ...prev,
        [variables.id as string]: {
          status: 'error',
          lastError: err.message || uiText('console.failed.to.connect.b4f2fd'),
        },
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
      void invalidateCatalog();
    },
  });
  const deleteMutation = trpc.mcpRouter.deleteMcp.useMutation({
    onSuccess: async () => {
      await invalidateCatalog();
      setPendingDelete(null);
      setDeleteError(null);
      onDeleted();
    },
    onError: (err) => setDeleteError(err.message || uiText('console.failed.to.delete.the.mcp.server.78b312')),
  });

  const isSaving = createMutation.isPending || updateMutation.isPending;
  const isConnecting = connectMutation.isPending || disconnectMutation.isPending;
  const canSave = draft.name.trim().length > 0 && (draft.transport === 'stdio' ? draft.command.trim().length > 0 : draft.url.trim().length > 0) && !isSaving;

  const save = async () => {
    const name = draft.name.trim();
    const command = draft.command.trim();
    if (!name || (draft.transport === 'stdio' ? !command : !draft.url.trim())) return;
    setFormError(null);
    setCommandError(null);
    setStatusMessage(null);
    if (draft.transport === 'stdio' && securityPolicy && !securityPolicy.allowedStdioCommands.includes(command)) {
      setCommandError(uiText('mcp.policy.commandDenied'));
      return;
    }

    if (draft.transport === 'streamable-http') {
      try {
        const address = new URL(draft.url.trim());
        if (address.protocol !== 'https:' || address.username || address.password) throw new Error();
      } catch {
        setFormError(uiText('mcp.transport.httpsRequired'));
        return;
      }
    }
    const payload = {
      name,
      transport: draft.transport as McpTransport,
      command: draft.transport === 'stdio' ? command : undefined,
      args: draft.transport === 'stdio' ? parseArgs(draft.args) : undefined,
      url: draft.transport === 'streamable-http' ? draft.url.trim() : undefined,
      envData: draft.transport === 'stdio' ? parseEnv(draft.env) : undefined,
    };
    try {
      const result = (isCreating || !server
        ? await createMutation.mutateAsync(payload)
        : await updateMutation.mutateAsync({
            id: server.id,
            ...payload,
          })) as unknown as McpServer;
      onCreated(result.id);
      setStatusMessage(uiText('components.mcp.server.saved.acb50c'));
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      let message = raw;
      try {
        const issues = JSON.parse(raw);
        if (Array.isArray(issues))
          message = issues
            .map((issue) => (typeof issue.message === 'string' ? issue.message : ''))
            .filter(Boolean)
            .join('; ');
      } catch {
        /* Domain errors already contain a readable message. */
      }
      if (/command|executable/i.test(message)) setCommandError(uiText('mcp.policy.commandDenied'));
      else setFormError(message);
    }
  };

  const connect = async () => {
    if (!server) return;
    setFormError(null);
    setStatusMessage(null);
    try {
      await connectMutation.mutateAsync({ id: server.id });
      setStatusMessage(uiText('components.mcp.server.connected.c71385'));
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
      setStatusMessage(uiText('components.mcp.server.disconnected.2aa2ef'));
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
        title={isCreating ? uiText('console.new.mcp.server.66b601') : uiText('chat.settings.cfe85a')}
        subtitle={uiText('mcp.transport.description')}
        right={server ? <ConnectionChip status={serverStatus} /> : undefined}
      >
        <div style={sectionBodyStyle}>
          <label style={labelStyle}>
            <span style={labelTextStyle}>{uiText('account.name.13030d')}</span>
            <input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="github" style={inputStyle} />
          </label>
          <label style={labelStyle}>
            <span style={labelTextStyle}>{uiText('mcp.transport.label')}</span>
            <select
              value={draft.transport}
              onChange={(event) => {
                setDraft((current) => ({ ...current, transport: event.target.value as McpDraft['transport'] }));
                setCommandError(null);
                setFormError(null);
              }}
              style={inputStyle}
            >
              <option value="stdio">{uiText('mcp.transport.stdio')}</option>
              <option value="streamable-http">{uiText('mcp.transport.streamableHttps')}</option>
            </select>
          </label>
          {draft.transport === 'streamable-http' ? (
            <label style={labelStyle}>
              <span style={labelTextStyle}>{uiText('mcp.transport.remoteUrl')}</span>
              <input
                type="url"
                value={draft.url}
                onChange={(event) => setDraft((current) => ({ ...current, url: event.target.value }))}
                placeholder={uiText('mcp.transport.urlExample')}
                style={inputStyle}
              />
            </label>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1.5fr',
                gap: 10,
              }}
            >
              <label style={labelStyle}>
                <span style={labelTextStyle}>{uiText('components.command.b03980')}</span>
                <input
                  value={draft.command}
                  onChange={(e) => setDraft((d) => ({ ...d, command: e.target.value }))}
                  placeholder="npx"
                  aria-invalid={commandError ? true : undefined}
                  aria-describedby="mcp-command-policy"
                  style={inputStyle}
                />
                <span id="mcp-command-policy" style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
                  {securityPolicy
                    ? uiText('mcp.policy.allowedCommands', {
                        commands: securityPolicy.allowedStdioCommands.join(', ') || '—',
                      })
                    : uiText('mcp.policy.loading')}
                </span>
                {commandError && (
                  <span role="alert" style={{ color: 'var(--lk-danger)' }}>
                    {commandError}
                  </span>
                )}
              </label>
              <label style={labelStyle}>
                <span style={labelTextStyle}>{uiText('components.arguments.ed343d')}</span>
                <input
                  value={draft.args}
                  onChange={(e) => setDraft((d) => ({ ...d, args: e.target.value }))}
                  placeholder="-y, @modelcontextprotocol/server-github"
                  style={inputStyle}
                />
              </label>
            </div>
          )}
        </div>
      </CollapsibleCard>

      {draft.transport === 'stdio' ? (
        <CollapsibleCard
          defaultExpanded={false}
          title={uiText('console.environment.variables.a42a00')}
          subtitle={uiText('console.credentials.and.configuration.passed.to.the.process.e4025b')}
        >
          <div style={sectionBodyStyle}>
            <label style={labelStyle}>
              <span style={labelTextStyle}>{uiText('console.environment.variables.a42a00')}</span>
              <textarea
                value={draft.env}
                onChange={(e) => setDraft((d) => ({ ...d, env: e.target.value }))}
                placeholder="GITHUB_TOKEN=ghp_..."
                rows={4}
                style={{
                  ...inputStyle,
                  height: 'auto',
                  padding: '8px 10px',
                  resize: 'vertical',
                  fontFamily: 'var(--lk-ff-mono)',
                }}
              />
            </label>
            {server && statuses[server.id]?.lastError && (
              <div
                style={{
                  padding: '8px 10px',
                  border: '1px solid var(--lk-divider)',
                  borderRadius: 8,
                  background: 'var(--lk-bg-2)',
                }}
              >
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
                  <Icon
                    name="ChevR"
                    size="sm"
                    style={{
                      transform: expanded === server.id ? 'rotate(90deg)' : undefined,
                    }}
                  />
                  {expanded === server.id ? uiText('components.hide.log.22820b') : uiText('console.connection.failed.view.log.adadc6')}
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
      ) : null}

      {server?.tools && server.tools.length > 0 && (
        <CollapsibleCard
          defaultExpanded
          title="Tools"
          subtitle={uiText('console.tools.discovered.8412ae', {
            value0: server.tools.length,
          })}
        >
          <div style={sectionBodyStyle}>
            {server.tools.map((tool) => (
              <div
                key={tool.id ?? tool.name}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  padding: '6px 0',
                  borderBottom: '1px solid var(--lk-border)',
                }}
              >
                <Icon
                  name="Tool"
                  size="sm"
                  style={{
                    marginTop: 2,
                    flexShrink: 0,
                    color: 'var(--lk-fg-3)',
                  }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{tool.name}</div>
                  {tool.description && (
                    <div
                      style={{
                        fontSize: 11,
                        color: 'var(--lk-fg-3)',
                        marginTop: 2,
                      }}
                    >
                      {tool.description}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </CollapsibleCard>
      )}

      <CollapsibleCard defaultExpanded title={uiText('console.actions.66c341')} subtitle={uiText('console.save.connect.and.delete.515786')}>
        <div style={sectionBodyStyle}>
          {formError && (
            <InlineStatus tone="error" compact>
              {formError}
            </InlineStatus>
          )}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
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
                {uiText('chat.delete.8e7c13')}
              </Button>
            ) : (
              <div />
            )}
            <div
              style={{
                display: 'flex',
                gap: 10,
                flexWrap: 'wrap',
                justifyContent: 'flex-end',
              }}
            >
              {server &&
                (isMcpConnected(server) ? (
                  <Button variant="ghost" size="sm" disabled={isConnecting || isSaving} onClick={disconnect}>
                    {disconnectMutation.isPending ? uiText('components.disconnecting.f3d9d7') : uiText('console.disconnect.f2bfd8')}
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" disabled={isConnecting || isSaving} onClick={connect}>
                    {connectMutation.isPending ? uiText('components.connecting.4c5412') : uiText('connectors.connect.7765ef')}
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
                {uiText('components.discard.63a77c')}
              </Button>
              <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={!canSave} onClick={save}>
                {isSaving ? uiText('common.saving') : uiText('chat.save.93bf2d')}
              </Button>
            </div>
          </div>
        </div>
      </CollapsibleCard>

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title={uiText('console.delete.mcp.server.613086')}
        message={
          pendingDelete
            ? uiText('console.this.removes.from.workspace.settings.e8ac59', {
                value0: pendingDelete.name,
              })
            : ''
        }
        confirmLabel={uiText('chat.delete.8e7c13')}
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
  const label = status === 'idle' ? uiText('console.not.tested.2fc65b') : status;
  return <Chip tone={tone}>{label}</Chip>;
}
