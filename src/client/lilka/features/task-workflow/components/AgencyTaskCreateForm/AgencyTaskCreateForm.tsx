import { type CSSProperties, type ReactNode, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { type TaskLike, taskLabel, toShortId, upsertTaskCache } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { trpc } from '@/client/lilka/service';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

type StartMode = 'auto' | 'manual' | 'dependency';

export interface AgencyTaskCreateFormProps {
  agencyId: string;
  disabled?: boolean;
  compact?: boolean;
  onCreated?: (task: TaskLike) => void;
  onError?: (message: string) => void;
}

const shellStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-1)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const fieldGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
  gap: 10,
};

const labelTextStyle: CSSProperties = {
  fontSize: 10.5,
  color: 'var(--lk-fg-4)',
  fontWeight: 700,
  textTransform: 'uppercase',
};

const modeButtonStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  height: 34,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 650,
  fontFamily: 'var(--lk-ff)',
};

export function AgencyTaskCreateForm({ agencyId, disabled = false, compact = false, onCreated, onError }: AgencyTaskCreateFormProps) {
  const utils = trpc.useUtils();
  const { agencyName, agencyEmoji, currentVersionLabel, tasks, steps, running, done, errored, refetch } = useAgencyKanban(agencyId, {
    subscribeToVisibleTasks: false,
  });
  const [input, setInput] = useState('');
  const [startMode, setStartMode] = useState<StartMode>('auto');
  const [dependsOnTaskId, setDependsOnTaskId] = useState('');
  const [targetStepId, setTargetStepId] = useState('');
  const [stepId, setStepId] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const createTask = trpc.taskRouter.createTask.useMutation({
    onSuccess: (task) => {
      if (task) {
        const nextTask = task as unknown as TaskLike;
        upsertTaskCache(utils, agencyId, nextTask);
        onCreated?.(nextTask);
      }
      setInput('');
      setStartMode('auto');
      setDependsOnTaskId('');
      setTargetStepId('');
      setStepId('');
      setLocalError(null);
      void refetch();
    },
    onError: (err) => {
      const message = err.message ?? 'Erro ao criar task';
      setLocalError(message);
      onError?.(message);
    },
  });

  const dependencyOptions = useMemo(() => tasks.slice(0, 20), [tasks]);
  const selectedDependency = dependencyOptions.find((task) => task.id === dependsOnTaskId) ?? null;
  const selectedTargetStep = steps.find((step) => step.id === targetStepId) ?? null;
  const selectedInitialStep = steps.find((step) => step.id === stepId) ?? null;
  const canCreate = !disabled && !createTask.isPending && (startMode !== 'dependency' || Boolean(dependsOnTaskId));
  const hasDraft = Boolean(input.trim() || dependsOnTaskId || targetStepId || stepId || startMode !== 'auto');

  const submit = () => {
    if (!canCreate) return;
    setLocalError(null);
    createTask.mutate({
      type: TaskType.AGENCY,
      agencyId,
      input: input.trim() || undefined,
      autoStart: startMode === 'auto',
      dependsOnTaskId: startMode === 'dependency' ? dependsOnTaskId : undefined,
      targetStepId: startMode === 'dependency' && targetStepId ? targetStepId : undefined,
      stepId: stepId || undefined,
    });
  };

  const reset = () => {
    setInput('');
    setStartMode('auto');
    setDependsOnTaskId('');
    setTargetStepId('');
    setStepId('');
    setLocalError(null);
  };

  return (
    <div style={{ ...shellStyle, padding: compact ? 10 : 14, opacity: disabled ? 0.65 : 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <EntityIdentityBadge kind="agency" name={agencyName || 'Agência'} emoji={agencyEmoji} size="sm" />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 12.5, fontWeight: 750, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {agencyName || 'Agência'}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>Workflow · {currentVersionLabel}</div>
        </div>
        {!compact && (
          <>
            <Metric label="Run" value={running} />
            <Metric label="Done" value={done} />
            <Metric label="Erro" value={errored} />
          </>
        )}
      </div>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={labelTextStyle}>Input principal</span>
        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Descreva o trabalho, contexto ou payload da task"
          disabled={disabled || createTask.isPending}
          style={{ ...inputStyle, height: 'auto', minHeight: compact ? 78 : 110, padding: '9px 10px', lineHeight: 1.45, resize: 'vertical' }}
        />
      </label>

      <div style={{ display: 'flex', gap: 6 }}>
        <ModeButton label="Agora" active={startMode === 'auto'} onClick={() => setStartMode('auto')} />
        <ModeButton label="Pausada" active={startMode === 'manual'} onClick={() => setStartMode('manual')} />
        <ModeButton label="Esperar" active={startMode === 'dependency'} onClick={() => setStartMode('dependency')} />
      </div>

      <div style={fieldGridStyle}>
        {startMode === 'dependency' && (
          <>
            <Field label="Esperar task">
              <select
                aria-label="Esperar task"
                value={dependsOnTaskId}
                onChange={(event) => setDependsOnTaskId(event.target.value)}
                disabled={disabled || createTask.isPending || dependencyOptions.length === 0}
                style={inputStyle}
              >
                <option value="">{dependencyOptions.length === 0 ? 'Nenhuma task disponível' : 'Selecione uma task'}</option>
                {dependencyOptions.map((task) => (
                  <option key={task.id} value={task.id}>
                    {toShortId(task.id)} · {taskLabel(task, agencyName || 'Task')}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Condição">
              <select
                aria-label="Condição da dependência"
                value={targetStepId}
                onChange={(event) => setTargetStepId(event.target.value)}
                disabled={disabled || createTask.isPending || !dependsOnTaskId}
                style={inputStyle}
              >
                <option value="">Task concluída</option>
                {steps.map((step) => (
                  <option key={step.id} value={step.id}>
                    Step #{step.order} · {step.name}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        <Field label="Coluna inicial">
          <select
            aria-label="Coluna inicial"
            value={stepId}
            onChange={(event) => setStepId(event.target.value)}
            disabled={disabled || createTask.isPending}
            style={inputStyle}
          >
            <option value="">Primeira coluna do workflow</option>
            {steps.map((step) => (
              <option key={step.id} value={step.id}>
                Step #{step.order} · {step.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div style={{ border: '1px solid var(--lk-border)', borderLeft: '4px solid var(--lk-accent)', borderRadius: 8, background: 'var(--lk-bg)', padding: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name={startMode === 'dependency' ? 'Git' : startMode === 'manual' ? 'Clock' : 'Play'} size="sm" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 750, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {input.trim() || agencyName || 'Nova task'}
            </div>
            <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
              <span>{startModeLabel(startMode)}</span>
              {selectedDependency && <span>depende de {toShortId(selectedDependency.id)}</span>}
              {selectedTargetStep && <span>até {selectedTargetStep.name}</span>}
              {selectedInitialStep && <span>coluna {selectedInitialStep.name}</span>}
            </div>
          </div>
          <StatusChip status={startMode === 'dependency' || startMode === 'manual' ? 'queued' : 'running'} />
        </div>
      </div>

      {(localError || (startMode === 'dependency' && dependencyOptions.length === 0)) && (
        <div role="alert" style={{ color: localError ? 'var(--lk-err)' : 'var(--lk-fg-3)', fontSize: 12 }}>
          {localError ?? 'Crie ou selecione uma task existente para usar dependência.'}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Button size="sm" disabled={!hasDraft || createTask.isPending} onClick={reset}>
          Limpar
        </Button>
        <Button variant="primary" size="sm" disabled={!canCreate} onClick={submit}>
          <Icon name="Play" size="sm" /> {createTask.isPending ? 'Criando...' : 'Criar task'}
        </Button>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={labelTextStyle}>{label}</span>
      {children}
    </div>
  );
}

function ModeButton({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        ...modeButtonStyle,
        borderColor: active ? 'var(--lk-accent)' : 'var(--lk-border)',
        background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg)',
        color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
      }}
    >
      {label}
    </button>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', minWidth: 34 }}>
      <span style={{ fontSize: 10, color: 'var(--lk-fg-4)' }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--lk-fg)' }}>{value}</span>
    </div>
  );
}

function startModeLabel(mode: StartMode): string {
  if (mode === 'manual') return 'Pausada';
  if (mode === 'dependency') return 'Aguardando dependência';
  return 'Inicia agora';
}
