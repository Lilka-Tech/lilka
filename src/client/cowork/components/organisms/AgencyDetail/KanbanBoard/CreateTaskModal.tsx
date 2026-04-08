import type React from 'react';
import { useState } from 'react';
import { Button } from '@/client/shared/components/atoms/Button';
import { Icon } from '@/client/shared/components/atoms/Icon';
import { Typography } from '@/client/shared/components/atoms/Typography';
import './CreateTaskModal.css';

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
    <div className="create-task-overlay" onClick={onClose}>
      <div className="create-task-content" onClick={(e) => e.stopPropagation()}>
        <div className="create-task-header">
          <span className="create-task-header__title">Nova Task</span>
          <button
            type="button"
            className="task-detail-close"
            onClick={onClose}
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="create-task-body">
          <div className="lilka-form-field">
            <Typography variant="label" color="surface-variant">
              Input *
            </Typography>
            <textarea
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

        <div className="create-task-footer">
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
