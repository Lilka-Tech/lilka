import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

const formStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
  gap: 10,
  padding: 14,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
};

const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 };
const labelStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 650 };
const textareaStyle: CSSProperties = { ...inputStyle, minHeight: 72, height: 'auto', resize: 'vertical', lineHeight: 1.45, padding: '8px 10px' };
const helpStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4 };

type ExecutorType = 'agency' | 'agent';
type AgentRecord = { id: string; name: string };
type AgencyRecord = { id: string; name: string };

export interface GoalCreateFormProps {
  conversationId: string;
  onCreated: (goalId: string) => void;
  onError: (message: string) => void;
  disabled?: boolean;
}

export function GoalCreateForm({ conversationId: _conversationId, onCreated, onError, disabled = false }: GoalCreateFormProps) {
  const utils = trpc.useUtils();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const createGoal = trpc.goalRouter.createGoal.useMutation({
    onSuccess: () => utils.goalRouter.queryGoals.invalidate(),
  });

  const [title, setTitle] = useState('');
  const [objective, setObjective] = useState('');
  const [successCriteria, setSuccessCriteria] = useState('');
  const [stopConditions, setStopConditions] = useState('');
  const [maxIterations, setMaxIterations] = useState('');
  const [executorType, setExecutorType] = useState<ExecutorType>('agency');
  const [executorId, setExecutorId] = useState('');

  const agents = (agentsQuery.data ?? []) as AgentRecord[];
  const agencies = (agenciesQuery.data ?? []) as AgencyRecord[];
  const executors = executorType === 'agency' ? agencies : agents;
  const limit = Number(maxIterations);
  const validLimit = Number.isInteger(limit) && limit >= 1 && limit <= 20;
  const canSubmit = !createGoal.isPending && !disabled && title.trim().length > 0 && objective.trim().length > 0 && validLimit && executorId.length > 0;

  const resetForm = () => {
    setTitle('');
    setObjective('');
    setSuccessCriteria('');
    setStopConditions('');
    setMaxIterations('');
    setExecutorId('');
  };

  const submit = () => {
    if (!canSubmit) return;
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
      {
        onSuccess: (data) => {
          resetForm();
          onCreated(data.id);
        },
        onError: (error) => {
          onError(error instanceof Error ? error.message : 'Não foi possível criar a meta.');
        },
      },
    );
  };

  return (
    <div style={formStyle}>
      <label style={{ ...fieldStyle, gridColumn: 'span 1' }}>
        <span style={labelStyle}>Título</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} style={inputStyle} placeholder="Corrigir fluxo de checkout" disabled={disabled} />
      </label>
      <label style={fieldStyle}>
        <span style={labelStyle}>Executor</span>
        <select
          value={executorType}
          onChange={(e) => {
            setExecutorType(e.target.value as ExecutorType);
            setExecutorId('');
          }}
          style={inputStyle}
          disabled={disabled}
        >
          <option value="agency">Agência</option>
          <option value="agent">Agente</option>
        </select>
      </label>
      <label style={fieldStyle}>
        <span style={labelStyle}>{executorType === 'agency' ? 'Agência' : 'Agente'}</span>
        <select value={executorId} onChange={(e) => setExecutorId(e.target.value)} style={inputStyle} disabled={disabled}>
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
          onChange={(e) => setMaxIterations(e.target.value)}
          style={inputStyle}
          inputMode="numeric"
          type="number"
          min={1}
          max={20}
          placeholder="1–20"
          disabled={disabled}
          aria-invalid={maxIterations.length > 0 && !validLimit}
        />
        <span style={helpStyle}>Obrigatório. 1 a 20 iterações.</span>
      </label>
      <label style={{ ...fieldStyle, gridColumn: '1 / -1' }}>
        <span style={labelStyle}>Objetivo</span>
        <textarea
          value={objective}
          onChange={(e) => setObjective(e.target.value)}
          style={textareaStyle}
          placeholder="Defina o resultado esperado."
          disabled={disabled}
        />
      </label>
      <label style={{ ...fieldStyle, gridColumn: '1 / -1' }}>
        <span style={labelStyle}>Critérios de sucesso (opcional)</span>
        <textarea
          value={successCriteria}
          onChange={(e) => setSuccessCriteria(e.target.value)}
          style={{ ...textareaStyle, minHeight: 56 }}
          disabled={disabled}
        />
      </label>
      <label style={{ ...fieldStyle, gridColumn: '1 / -1' }}>
        <span style={labelStyle}>Condições de parada (opcional)</span>
        <textarea value={stopConditions} onChange={(e) => setStopConditions(e.target.value)} style={{ ...textareaStyle, minHeight: 56 }} disabled={disabled} />
      </label>
      <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Flag" size="sm" />} onClick={submit} disabled={!canSubmit}>
          {createGoal.isPending ? 'Criando meta…' : 'Criar e iniciar'}
        </Button>
      </div>
    </div>
  );
}
