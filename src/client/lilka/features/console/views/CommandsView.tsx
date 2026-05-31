// @ts-nocheck
import { Terminal } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const headerStyle: CSSProperties = { padding: '18px 22px 14px', borderBottom: '1px solid var(--lk-border)', display: 'flex', alignItems: 'center', gap: 10 };
const listStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: 16 };
const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '10px 14px',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  marginBottom: 6,
};
const formStyle: CSSProperties = {
  padding: 16,
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
  alignItems: 'flex-end',
};

export function CommandsView() {
  const utils = trpc.useUtils();
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const createMutation = trpc.commandRouter.createCommand.useMutation({ onSuccess: () => utils.commandRouter.queryCommands.invalidate() });
  const deleteMutation = trpc.commandRouter.deleteCommand.useMutation({ onSuccess: () => utils.commandRouter.queryCommands.invalidate() });

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [agentId, setAgentId] = useState('');

  const commands = (commandsQuery.data ?? []) as Array<{ id: string; name: string; description: string; agentId: string; inputTemplate?: string | null }>;
  const agents = (agentsQuery.data ?? []) as Array<{ id: string; name: string }>;

  const handleCreate = () => {
    if (!name.trim() || !description.trim() || !agentId) return;
    createMutation.mutate({ name: name.trim(), description: description.trim(), agentId } as never);
    setName('');
    setDescription('');
  };

  return (
    <section style={rootStyle} aria-label="Commands">
      <header style={headerStyle}>
        <Icon name="Terminal" size="md" />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 16, fontWeight: 650 }}>Commands</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 1 }}>Comandos reutilizáveis vinculados a agentes.</div>
        </div>
      </header>

      <div style={formStyle}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 160px' }}>
          <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600 }}>Nome</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="/analyze" style={inputStyle} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '2 1 240px' }}>
          <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600 }}>Descrição</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Analisa o código selecionado" style={inputStyle} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '0 1 180px' }}>
          <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600 }}>Agente</span>
          <select value={agentId} onChange={(e) => setAgentId(e.target.value)} style={inputStyle}>
            <option value="">Selecione…</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <Button variant="primary" size="sm" onClick={handleCreate} disabled={createMutation.isPending || !name.trim() || !agentId}>
          Criar
        </Button>
      </div>

      <div style={listStyle}>
        {commandsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center', padding: 32 }}>Carregando…</div>}
        {!commandsQuery.isLoading && commands.length === 0 && (
          <EmptyState icon={Terminal} title="Nenhum command" description="Crie um command para disponibilizá-lo no PromptAssist e em workflows." />
        )}
        {commands.map((cmd) => (
          <div key={cmd.id} style={rowStyle}>
            <Icon name="Terminal" size="sm" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{cmd.name}</div>
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 1 }}>{cmd.description}</div>
            </div>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-4)', fontFamily: 'var(--lk-ff-mono)' }}>
              {agents.find((a) => a.id === cmd.agentId)?.name ?? cmd.agentId.slice(0, 8)}
            </span>
            <Button size="sm" onClick={() => deleteMutation.mutate({ id: cmd.id })} disabled={deleteMutation.isPending}>
              Excluir
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}
