import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';

export interface SkillsTabProps {
  agent: AgentResponse;
}

const rootStyle: CSSProperties = {
  height: '100%',
  padding: 20,
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 14,
  overflow: 'auto',
};

/**
 * SkillsTab — two-column Card grid toggling Skills + Tools for an agent.
 *
 * Round-5 changes:
 * - wires `skillRouter.deleteSkill` so users can remove junk/test skills
 *   (e.g. `resssss`, `sk-ralph-loop=>`) that bypassed the old DTO validation.
 * - adds a "Mostrar inválidas" toggle that surfaces skills flagged by the
 *   server as invalid so they can be inspected/deleted before they stay
 *   hidden again.
 */
export function SkillsTab({ agent }: SkillsTabProps) {
  const [showInvalid, setShowInvalid] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>(() => (agent.skills ?? []).map((s) => s.id));
  const [selectedToolIds, setSelectedToolIds] = useState<string[]>(() => (agent.toolPermissions ?? []).map((t) => t.toolId));

  const skillsQuery = trpc.skillRouter.querySkills.useQuery({ includeInvalid: showInvalid });
  const toolsQuery = trpc.toolRouter.queryTools.useQuery();
  const utils = trpc.useUtils();

  const updateAgentMutation = trpc.agentRouter.updateAgent.useMutation({
    onSuccess: () => {
      setToggleError(null);
      void utils.agentRouter.queryAgents.invalidate();
      void utils.agentRouter.queryAgentById.invalidate({ id: agent.id });
    },
  });

  const deleteMutation = trpc.skillRouter.deleteSkill.useMutation({
    onSuccess: () => {
      setPendingDelete(null);
      setDeleteError(null);
      utils.skillRouter.querySkills.invalidate();
    },
    onError: (err) => {
      setDeleteError(err.message || 'Falha ao remover skill');
    },
  });

  useEffect(() => {
    setSelectedSkillIds((agent.skills ?? []).map((s) => s.id));
    setSelectedToolIds((agent.toolPermissions ?? []).map((t) => t.toolId));
  }, [agent.skills, agent.toolPermissions]);

  const activeSkillIds = useMemo(() => new Set<string>(selectedSkillIds), [selectedSkillIds]);
  const activeToolIds = useMemo(() => new Set<string>(selectedToolIds), [selectedToolIds]);

  const toggleSkill = (skillId: string, next: boolean) => {
    const previous = selectedSkillIds;
    const nextSkillIds = next ? Array.from(new Set([...previous, skillId])) : previous.filter((id) => id !== skillId);
    setToggleError(null);
    setSelectedSkillIds(nextSkillIds);
    updateAgentMutation.mutate(
      { id: agent.id, skillIds: nextSkillIds },
      {
        onError: (err) => {
          setSelectedSkillIds(previous);
          setToggleError(err.message || 'Falha ao atualizar skills do agente.');
        },
      },
    );
  };

  const toggleTool = (toolId: string, next: boolean) => {
    const previous = selectedToolIds;
    const nextToolIds = next ? Array.from(new Set([...previous, toolId])) : previous.filter((id) => id !== toolId);
    setToggleError(null);
    setSelectedToolIds(nextToolIds);
    updateAgentMutation.mutate(
      { id: agent.id, toolPermissions: nextToolIds.map((id) => ({ toolId: id })) },
      {
        onError: (err) => {
          setSelectedToolIds(previous);
          setToggleError(err.message || 'Falha ao atualizar tools do agente.');
        },
      },
    );
  };

  return (
    <div style={rootStyle}>
      <Card
        title="Skills"
        subtitle="Habilidades pré-definidas que o agente pode invocar"
        right={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--lk-fg-3)' }}>
              <input type="checkbox" checked={showInvalid} onChange={(e) => setShowInvalid(e.target.checked)} style={{ cursor: 'pointer' }} />
              Mostrar inválidas
            </label>
            <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} disabled title="Criação de skills fica no editor de skills">
              Adicionar skill
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {toggleError && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{toggleError}</div>}
          {(skillsQuery.data ?? []).map((s) => {
            const on = activeSkillIds.has(s.id);
            return (
              <div
                key={s.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: 12,
                  background: on ? 'var(--lk-bg)' : 'var(--lk-bg-2)',
                  border: `1px solid ${on ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                  borderRadius: 8,
                }}
              >
                <div
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 6,
                    background: on ? 'var(--lk-accent-soft)' : 'var(--lk-bg-3)',
                    color: on ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <Icon name="Sparkles" />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{s.name}</div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--lk-fg-3)',
                      marginTop: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {s.description}
                  </div>
                </div>
                <Toggle on={on} disabled={updateAgentMutation.isPending} onChange={(next) => toggleSkill(s.id, next)} />
                <Button
                  size="sm"
                  variant="ghost"
                  iconOnly
                  aria-label={`Remover skill ${s.name}`}
                  leftIcon={<Icon name="Trash" size="sm" />}
                  onClick={() => {
                    setDeleteError(null);
                    setPendingDelete({ id: s.id, name: s.name });
                  }}
                />
              </div>
            );
          })}
          {skillsQuery.data?.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 11.5 }}>Nenhuma skill cadastrada.</div>}
        </div>
      </Card>

      <Card
        title="Tools (function calls)"
        subtitle="Handlers customizados e integrações"
        right={
          <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} disabled title="Cadastro de tools ainda não está disponível nesta tela">
            Nova tool indisponível
          </Button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {toggleError && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{toggleError}</div>}
          {(toolsQuery.data ?? []).map((t) => {
            const on = activeToolIds.has(t.id);
            return (
              <div
                key={t.id}
                style={{
                  padding: 12,
                  background: on ? 'var(--lk-bg)' : 'var(--lk-bg-2)',
                  border: `1px solid ${on ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                  borderRadius: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Icon name="Tool" size="sm" style={{ color: on ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
                  <div className="lk-mono" style={{ fontSize: 12.5, fontWeight: 600, flex: 1 }}>
                    {t.name}
                  </div>
                  <Toggle on={on} disabled={updateAgentMutation.isPending} onChange={(next) => toggleTool(t.id, next)} />
                </div>
                <div
                  className="lk-mono"
                  style={{
                    fontSize: 11,
                    color: 'var(--lk-fg-3)',
                    marginTop: 4,
                    marginLeft: 22,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {t.description}
                </div>
              </div>
            );
          })}
          {toolsQuery.data?.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 11.5 }}>Nenhuma tool cadastrada.</div>}
        </div>
      </Card>

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Remover skill"
        message={pendingDelete ? `Tem certeza que deseja remover a skill "${pendingDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Remover"
        variant="danger"
        isPending={deleteMutation.isPending}
        errorMessage={deleteError}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteMutation.mutate({ id: pendingDelete.id });
        }}
        onCancel={() => {
          setPendingDelete(null);
          setDeleteError(null);
        }}
      />
    </div>
  );
}
