import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const bodyStyle: CSSProperties = { flex: 1, minHeight: 0, overflowY: 'auto', padding: 16, display: 'grid', gap: 12 };
const formStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
  gap: 10,
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
};
const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 };
const labelStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 650 };
const helpStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4, overflowWrap: 'anywhere' };
const textareaStyle: CSSProperties = { ...inputStyle, minHeight: 82, height: 'auto', resize: 'vertical', lineHeight: 1.45, padding: '9px 10px' };
const rowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  gap: 10,
  alignItems: 'start',
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  minWidth: 0,
};
const titleStyle: CSSProperties = { fontSize: 13, fontWeight: 750, color: 'var(--lk-fg)', overflowWrap: 'anywhere' };
const metaStyle: CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6, fontSize: 11, color: 'var(--lk-fg-3)' };
const chipStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 999,
  padding: '3px 7px',
  background: 'var(--lk-bg-2)',
  maxWidth: 220,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};
const actionsStyle: CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' };

type ExecutorType = 'agency' | 'agent';

type GoalRecord = {
  id: string;
  title: string;
  objective: string;
  successCriteria: string | null;
  stopConditions: string | null;
  maxIterations: number;
  iterationCount: number;
  status: 'active' | 'paused' | 'completed' | 'failed' | 'blocked' | 'cancelled';
  executorType: ExecutorType;
  agentId: string | null;
  agencyId: string | null;
  currentTaskId: string | null;
  summary: string | null;
  lastDecisionReason: string | null;
};

type AgentRecord = { id: string; name: string };
type AgencyRecord = { id: string; name: string };

const statusLabels: Record<GoalRecord['status'], string> = {
  active: 'ativa',
  paused: 'pausada',
  completed: 'concluída',
  failed: 'falhou',
  blocked: 'bloqueada',
  cancelled: 'cancelada',
};

function mutationMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function GoalsView() {
  const utils = trpc.useUtils();
  const goalsQuery = trpc.goalRouter.queryGoals.useQuery();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const createGoal = trpc.goalRouter.createGoal.useMutation({
    onSuccess: () => utils.goalRouter.queryGoals.invalidate(),
  });
  const changeStatus = trpc.goalRouter.changeGoalStatus.useMutation({
    onSuccess: () => utils.goalRouter.queryGoals.invalidate(),
  });

  const [title, setTitle] = useState('');
  const [objective, setObjective] = useState('');
  const [successCriteria, setSuccessCriteria] = useState('');
  const [stopConditions, setStopConditions] = useState('');
  const [maxIterations, setMaxIterations] = useState('');
  const [executorType, setExecutorType] = useState<ExecutorType>('agency');
  const [executorId, setExecutorId] = useState('');

  const goals = (goalsQuery.data ?? []) as GoalRecord[];
  const agents = (agentsQuery.data ?? []) as AgentRecord[];
  const agencies = (agenciesQuery.data ?? []) as AgencyRecord[];
  const executors = executorType === 'agency' ? agencies : agents;
  const limit = Number(maxIterations);
  const validLimit = Number.isInteger(limit) && limit >= 1 && limit <= 20;
  const canCreate = !createGoal.isPending && title.trim().length > 0 && objective.trim().length > 0 && validLimit && executorId.length > 0;
  const executorNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const agency of agencies) map.set(agency.id, agency.name);
    for (const agent of agents) map.set(agent.id, agent.name);
    return map;
  }, [agencies, agents]);

  const resetForm = () => {
    setTitle('');
    setObjective('');
    setSuccessCriteria('');
    setStopConditions('');
    setMaxIterations('');
    setExecutorId('');
  };

  const submit = () => {
    if (!canCreate) return;
    createGoal.mutate(
      {
        title: title.trim(),
        objective: objective.trim(),
        successCriteria: successCriteria.trim() || null,
        stopConditions: stopConditions.trim() || null,
        maxIterations: limit,
        executorType,
        agentId: executorType === 'agent' ? executorId : null,
        agencyId: executorType === 'agency' ? executorId : null,
        autoStart: true,
      },
      { onSuccess: resetForm },
    );
  };

  const setStatus = (id: string, status: 'active' | 'paused' | 'completed' | 'cancelled') => {
    changeStatus.mutate({ id, status });
  };

  return (
    <section style={rootStyle} aria-label="Metas">
      <TopBar icon="Flag" title="Metas" subtitle="Objetivos persistentes com loops limitados." />
      <div style={bodyStyle}>
        <div style={formStyle}>
          <label style={{ ...fieldStyle, gridColumn: 'span 1' }}>
            <span style={labelStyle}>Título</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} style={inputStyle} placeholder="Corrigir fluxo de checkout" />
          </label>
          <label style={fieldStyle}>
            <span style={labelStyle}>Executor</span>
            <select
              value={executorType}
              onChange={(event) => {
                setExecutorType(event.target.value as ExecutorType);
                setExecutorId('');
              }}
              style={inputStyle}
            >
              <option value="agency">Agência</option>
              <option value="agent">Agente</option>
            </select>
          </label>
          <label style={fieldStyle}>
            <span style={labelStyle}>{executorType === 'agency' ? 'Agência' : 'Agente'}</span>
            <select value={executorId} onChange={(event) => setExecutorId(event.target.value)} style={inputStyle}>
              <option value="">Selecione</option>
              {executors.map((executor) => (
                <option key={executor.id} value={executor.id}>
                  {executor.name}
                </option>
              ))}
            </select>
          </label>
          <label style={fieldStyle}>
            <span style={labelStyle}>Limite de loops</span>
            <input
              value={maxIterations}
              onChange={(event) => setMaxIterations(event.target.value)}
              style={inputStyle}
              inputMode="numeric"
              type="number"
              min={1}
              max={20}
              placeholder="Obrigatório"
              aria-invalid={maxIterations.length > 0 && !validLimit}
            />
            <span style={helpStyle}>Obrigatório. Aceita 1 a 20 iterações.</span>
          </label>
          <label style={{ ...fieldStyle, gridColumn: '1 / -1' }}>
            <span style={labelStyle}>Objetivo</span>
            <textarea
              value={objective}
              onChange={(event) => setObjective(event.target.value)}
              style={textareaStyle}
              placeholder="Defina o resultado esperado."
            />
          </label>
          <label style={{ ...fieldStyle, gridColumn: '1 / -1' }}>
            <span style={labelStyle}>Critérios de sucesso</span>
            <textarea value={successCriteria} onChange={(event) => setSuccessCriteria(event.target.value)} style={{ ...textareaStyle, minHeight: 64 }} />
          </label>
          <label style={{ ...fieldStyle, gridColumn: '1 / -1' }}>
            <span style={labelStyle}>Condições de parada</span>
            <textarea value={stopConditions} onChange={(event) => setStopConditions(event.target.value)} style={{ ...textareaStyle, minHeight: 64 }} />
          </label>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            <Button size="sm" onClick={resetForm} disabled={createGoal.isPending}>
              Limpar
            </Button>
            <Button variant="primary" size="sm" leftIcon={<Icon name="Flag" size="sm" />} onClick={submit} disabled={!canCreate}>
              {createGoal.isPending ? 'Criando meta' : 'Criar e iniciar'}
            </Button>
          </div>
        </div>

        {goalsQuery.isLoading && <InlineStatus>Carregando metas e estado das iterações.</InlineStatus>}
        {goalsQuery.isError && <InlineStatus tone="error">Não foi possível carregar as metas.</InlineStatus>}
        {createGoal.isError && (
          <InlineStatus tone="error">{mutationMessage(createGoal.error, 'Não foi possível criar a meta. Revise os campos e tente novamente.')}</InlineStatus>
        )}
        {changeStatus.isError && <InlineStatus tone="error">{mutationMessage(changeStatus.error, 'Não foi possível alterar o status da meta.')}</InlineStatus>}
        {!goalsQuery.isLoading && !goalsQuery.isError && goals.length === 0 && (
          <EmptyState icon="Flag" title="Nenhuma meta criada" description="Crie uma meta com executor e limite obrigatório para iniciar um loop controlado." />
        )}
        {goals.map((goal) => {
          const executorIdValue = goal.executorType === 'agency' ? goal.agencyId : goal.agentId;
          const executorLabel = executorIdValue ? (executorNameById.get(executorIdValue) ?? executorIdValue) : 'Sem executor';
          return (
            <article key={goal.id} style={rowStyle}>
              <div style={{ minWidth: 0 }}>
                <div style={titleStyle}>{goal.title}</div>
                <div style={{ marginTop: 5, fontSize: 12, lineHeight: 1.45, color: 'var(--lk-fg-2)', overflowWrap: 'anywhere' }}>{goal.objective}</div>
                {goal.summary ? <div style={{ marginTop: 6, fontSize: 12, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>{goal.summary}</div> : null}
                <div style={metaStyle}>
                  <span style={chipStyle}>{statusLabels[goal.status]}</span>
                  <span style={chipStyle}>
                    {goal.iterationCount}/{goal.maxIterations} loops
                  </span>
                  <span style={chipStyle}>{executorLabel}</span>
                  {goal.currentTaskId ? <span style={chipStyle}>task {goal.currentTaskId.slice(0, 8)}</span> : null}
                </div>
                {goal.lastDecisionReason ? <div style={{ marginTop: 6, ...helpStyle }}>{goal.lastDecisionReason}</div> : null}
              </div>
              <div style={actionsStyle}>
                {goal.status === 'active' ? (
                  <Button size="sm" onClick={() => setStatus(goal.id, 'paused')} disabled={changeStatus.isPending}>
                    Pausar
                  </Button>
                ) : null}
                {goal.status === 'paused' || goal.status === 'blocked' || goal.status === 'failed' ? (
                  <Button size="sm" onClick={() => setStatus(goal.id, 'active')} disabled={changeStatus.isPending}>
                    Retomar
                  </Button>
                ) : null}
                {goal.status === 'active' || goal.status === 'paused' || goal.status === 'blocked' ? (
                  <Button size="sm" onClick={() => setStatus(goal.id, 'completed')} disabled={changeStatus.isPending}>
                    Concluir
                  </Button>
                ) : null}
                {goal.status === 'active' || goal.status === 'paused' ? (
                  <Button size="sm" onClick={() => setStatus(goal.id, 'cancelled')} disabled={changeStatus.isPending}>
                    Cancelar
                  </Button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
