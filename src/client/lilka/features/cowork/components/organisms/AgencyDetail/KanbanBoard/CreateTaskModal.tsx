import type React from 'react';
import { useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Button } from '@/client/lilka/components/ui/button';

interface StepData {
  id: string;
  name: string;
  order: number;
}

interface TaskData {
  id: string;
  input: string;
  status: string;
}

interface CreateTaskModalProps {
  agencyId: string;
  steps: StepData[];
  tasks: TaskData[];
  isCreating: boolean;
  onCreate: (input: {
    input: string;
    targetStepId?: string;
    dependsOnTaskId?: string;
  }) => Promise<void>;
  onClose: () => void;
}

export const CreateTaskModal: React.FC<CreateTaskModalProps> = ({
  steps,
  tasks,
  isCreating,
  onCreate,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const [targetStepId, setTargetStepId] = useState('');
  const [dependsOnTaskId, setDependsOnTaskId] = useState('');

  const handleSubmit = async () => {
    if (!input.trim()) return;
    await onCreate({
      input: input.trim(),
      targetStepId: targetStepId || undefined,
      dependsOnTaskId: dependsOnTaskId || undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-[rgba(0,0,0,0.6)]"
      onClick={onClose}
    >
      <div
        className="flex w-[90%] max-w-[480px] flex-col overflow-hidden rounded-lg border border-[var(--outline)] bg-[hsl(var(--surface-container))] shadow-[0_12px_32px_rgba(0,0,0,0.4)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--outline-variant)] p-[var(--spacing-4)]">
          <span className="text-base font-semibold text-[var(--on-surface)]">Nova Task</span>
          <button
            type="button"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-[var(--on-surface-variant)] transition-colors hover:bg-[hsl(var(--surface-container-high))]"
            onClick={onClose}
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="flex flex-col gap-[var(--spacing-4)] p-[var(--spacing-4)]">
          <div className="lilka-form-field">
            <Typography variant="label" color="surface-variant">
              Input *
            </Typography>
            <textarea
              className="box-border min-h-[80px] w-full resize-y rounded-sm border border-[var(--outline-variant)] bg-[hsl(var(--surface-container-lowest))] px-[var(--spacing-3)] py-[var(--spacing-2)] font-sans text-sm text-[var(--on-surface)] focus:border-[rgba(6,182,212,0.3)] focus:shadow-[0_0_0_3px_rgba(6,182,212,0.08)] focus:outline-none"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Descreva o input da task..."
              autoFocus
            />
          </div>

          <div className="lilka-form-field">
            <Typography variant="label" color="surface-variant">
              Depende de (opcional)
            </Typography>
            <select
              className="lilka-select"
              value={dependsOnTaskId}
              onChange={(e) => setDependsOnTaskId(e.target.value)}
            >
              <option value="">Nenhuma dependência</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.id.slice(0, 8)} — {t.input.slice(0, 40)}
                </option>
              ))}
            </select>
          </div>

          {dependsOnTaskId && (
            <div className="lilka-form-field">
              <Typography variant="label" color="surface-variant">
                Esperar até step (opcional)
              </Typography>
              <select
                className="lilka-select"
                value={targetStepId}
                onChange={(e) => setTargetStepId(e.target.value)}
              >
                <option value="">Task completa</option>
                {steps.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-[var(--spacing-2)] border-t border-[var(--outline-variant)] px-[var(--spacing-4)] py-[var(--spacing-3)]">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleSubmit}
            disabled={!input.trim() || isCreating}
          >
            {isCreating ? 'Criando...' : 'Criar Task'}
          </Button>
        </div>
      </div>
    </div>
  );
};
