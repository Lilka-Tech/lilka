import type React from 'react';
import { useEffect, useState } from 'react';
import { Button } from '../../../atoms/Button/Button';
import { Input } from '../../../atoms/Input/Input';
import { Select } from '../../../atoms/Select/Select';
import { Typography } from '../../../atoms/Typography/Typography';
import type { StepData } from './useWorkflowSteps';
import './StepEditPanel.css';

interface StepEditPanelProps {
  step: StepData;
  agents: { id: string; name: string }[];
  onUpdate: (data: {
    name?: string;
    description?: string;
    agentId?: string;
    numberOfReexecutions?: number;
  }) => void;
  onClose: () => void;
  isPending: boolean;
}

export const StepEditPanel: React.FC<StepEditPanelProps> = ({
  step,
  agents,
  onUpdate,
  onClose,
  isPending,
}) => {
  const [form, setForm] = useState({
    name: step.name,
    description: step.description || '',
    agentId: step.agentId || '',
    numberOfReexecutions: step.numberOfReexecutions || 0,
  });

  useEffect(() => {
    setForm({
      name: step.name,
      description: step.description || '',
      agentId: step.agentId || '',
      numberOfReexecutions: step.numberOfReexecutions || 0,
    });
  }, [step]);

  const handleSave = () => {
    onUpdate({
      name: form.name,
      description: form.description || undefined,
      agentId: form.agentId || undefined,
      numberOfReexecutions: form.numberOfReexecutions || undefined,
    });
  };

  return (
    <div className="step-edit-panel">
      <div className="step-edit-panel__header">
        <Typography variant="title">Editar Step</Typography>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Fechar
        </Button>
      </div>
      <div className="step-edit-panel__fields">
        <div className="step-edit-field">
          <span className="step-edit-label">Nome</span>
          <Input
            fullWidth
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
        </div>
        <div className="step-edit-field step-edit-field--full">
          <span className="step-edit-label">Descrição</span>
          <textarea
            className="step-edit-field__textarea"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            rows={5}
          />
        </div>
        <div className="step-edit-field">
          <span className="step-edit-label">Agente</span>
          <Select
            fullWidth
            value={form.agentId}
            onChange={(e) => setForm((f) => ({ ...f, agentId: e.target.value }))}
          >
            <option value="">Nenhum</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="step-edit-field">
          <span className="step-edit-label">Re-execu&#231;&#245;es</span>
          <Input
            type="number"
            value={String(form.numberOfReexecutions)}
            onChange={(e) =>
              setForm((f) => ({ ...f, numberOfReexecutions: Number(e.target.value) }))
            }
          />
        </div>
      </div>
      <div className="step-edit-panel__actions">
        <Button variant="primary" size="sm" onClick={handleSave} disabled={!form.name || isPending}>
          Salvar
        </Button>
        <Button variant="cancel" size="sm" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </div>
  );
};
