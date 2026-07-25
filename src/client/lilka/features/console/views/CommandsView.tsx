import { Terminal } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { consolePanelContentStyle, consolePanelStyle, consoleTabSectionsCss, consoleViewRootStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { trpc } from '@/client/lilka/service';

const formStyle: CSSProperties = {
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
  alignItems: 'flex-end',
  minWidth: 0,
};
const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '10px 12px',
  minHeight: 52,
  boxSizing: 'border-box',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  marginBottom: 6,
  minWidth: 0,
  flexWrap: 'wrap',
};
const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 };
const labelTextStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600 };
const commandNameStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};
const commandDescriptionStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  marginTop: 1,
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
  maxHeight: 34,
  overflow: 'hidden',
};
const agentBadgeStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-4)',
  fontFamily: 'var(--lk-ff-mono)',
  maxWidth: 180,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: '0 1 auto',
};

const commandInputStyle: CSSProperties = {
  ...inputStyle,
  height: 44,
  minHeight: 44,
};

type CommandRecord = {
  id: string;
  name: string;
  description: string;
  agentId: string;
  inputTemplate?: string | null;
};

type AgentRecord = {
  id: string;
  name: string;
};

const getMutationMessage = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

export function CommandsView() {
  const utils = trpc.useUtils();
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const createMutation = trpc.commandRouter.createCommand.useMutation({
    onSuccess: () => utils.commandRouter.queryCommands.invalidate(),
  });
  const deleteMutation = trpc.commandRouter.deleteCommand.useMutation({
    onSuccess: () => utils.commandRouter.queryCommands.invalidate(),
  });

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [agentId, setAgentId] = useState('');
  const [deletingCommandId, setDeletingCommandId] = useState<string | null>(null);

  const commands = (commandsQuery.data ?? []) as CommandRecord[];
  const agents = (agentsQuery.data ?? []) as AgentRecord[];
  const createDisabled = createMutation.isPending || !name.trim() || !description.trim() || !agentId;

  const handleCreate = () => {
    if (!name.trim() || !description.trim() || !agentId) return;
    createMutation.mutate(
      { name: name.trim(), description: description.trim(), agentId },
      {
        onSuccess: () => {
          setName('');
          setDescription('');
        },
      },
    );
  };

  const handleDelete = (cmd: CommandRecord) => {
    setDeletingCommandId(cmd.id);
    deleteMutation.mutate(
      { id: cmd.id },
      {
        onSettled: () => setDeletingCommandId(null),
      },
    );
  };

  return (
    <section style={consoleViewRootStyle} aria-label="Commands">
      <div style={consolePanelStyle} role="tabpanel">
        <div className="lk-console-tab-sections" style={consolePanelContentStyle}>
          <style>{consoleTabSectionsCss}</style>

          <CollapsibleCard defaultExpanded title="Novo comando" subtitle="Nome, descrição e agente vinculado">
            <div style={formStyle}>
              <label style={{ ...fieldStyle, flex: '1 1 180px' }}>
                <span style={labelTextStyle}>Nome</span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="/analisar" style={commandInputStyle} aria-label="Nome do comando" />
              </label>
              <label style={{ ...fieldStyle, flex: '2 1 260px' }}>
                <span style={labelTextStyle}>Descrição</span>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Analisa o código selecionado"
                  style={commandInputStyle}
                  aria-label="Descrição do comando"
                />
              </label>
              <label style={{ ...fieldStyle, flex: '1 1 200px' }}>
                <span style={labelTextStyle}>Agente</span>
                <select value={agentId} onChange={(e) => setAgentId(e.target.value)} style={commandInputStyle} aria-label="Agente vinculado ao comando">
                  <option value="">Selecione…</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <Button variant="primary" size="sm" onClick={handleCreate} disabled={createDisabled} style={{ minHeight: 44, flex: '0 0 auto' }}>
                {createMutation.isPending ? 'Criando comando...' : 'Criar comando'}
              </Button>
            </div>
            {createMutation.isError ? (
              <InlineStatus tone="error" style={{ marginTop: 8 }}>
                {getMutationMessage(createMutation.error, 'Não foi possível criar o comando. Revise os campos e tente novamente.')}
              </InlineStatus>
            ) : null}
          </CollapsibleCard>

          <CollapsibleCard
            defaultExpanded={false}
            title="Comandos"
            subtitle="Atalhos registrados no workspace"
            right={<span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{commands.length}</span>}
          >
            {commandsQuery.isLoading && (
              <InlineStatus>Carregando comandos do workspace. A lista vai mostrar nome, agente vinculado e ação de exclusão.</InlineStatus>
            )}
            {commandsQuery.isError && (
              <InlineStatus tone="error">
                Não foi possível carregar os comandos. Atualize o Console ou tente novamente depois de verificar o servidor local.
              </InlineStatus>
            )}
            {agentsQuery.isError && !commandsQuery.isLoading && (
              <InlineStatus
                icon="Flag"
                style={{
                  borderColor: 'var(--lk-run)',
                  background: 'var(--lk-run-soft)',
                  color: 'var(--lk-fg-2)',
                  marginBottom: 8,
                }}
              >
                A lista de agentes não carregou. Comandos existentes continuam visíveis, mas a criação precisa de um agente.
              </InlineStatus>
            )}
            {deleteMutation.isError && (
              <InlineStatus tone="error" style={{ marginBottom: 8 }}>
                {getMutationMessage(deleteMutation.error, 'Não foi possível excluir o comando. Tente novamente.')}
              </InlineStatus>
            )}
            {!commandsQuery.isLoading && !commandsQuery.isError && commands.length === 0 && (
              <EmptyState
                icon={Terminal}
                title="Crie o primeiro comando"
                description="Comandos deixam prompts recorrentes disponíveis no PromptAssist e em workflows. Preencha nome, descrição e agente para registrar um atalho."
                actions={[{ label: 'Preparar comando', variant: 'primary', onClick: () => setName('/') }]}
              />
            )}
            {commands.map((cmd) => {
              const agentLabel = agents.find((a) => a.id === cmd.agentId)?.name ?? cmd.agentId;
              const isDeleting = deletingCommandId === cmd.id && deleteMutation.isPending;

              return (
                <div key={cmd.id} style={rowStyle}>
                  <Icon name="Terminal" size="sm" style={{ flex: '0 0 auto' }} />
                  <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                    <div style={commandNameStyle} title={cmd.name}>
                      {cmd.name}
                    </div>
                    <div style={commandDescriptionStyle} title={cmd.description}>
                      {cmd.description}
                    </div>
                  </div>
                  <span style={agentBadgeStyle} title={agentLabel}>
                    {agentLabel}
                  </span>
                  <Button
                    size="sm"
                    onClick={() => handleDelete(cmd)}
                    disabled={deleteMutation.isPending}
                    aria-label={`Excluir comando ${cmd.name}`}
                    style={{ minHeight: 44, flex: '0 0 auto' }}
                  >
                    {isDeleting ? 'Excluindo...' : 'Excluir'}
                  </Button>
                </div>
              );
            })}
          </CollapsibleCard>
        </div>
      </div>
    </section>
  );
}
