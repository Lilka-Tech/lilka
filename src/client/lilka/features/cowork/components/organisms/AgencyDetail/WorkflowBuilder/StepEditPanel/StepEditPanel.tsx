import type React from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Input } from '@/client/lilka/components/atoms/Input';
import { Select } from '@/client/lilka/components/atoms/Select';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import type { StepData } from '../useWorkflowSteps';
import './StepEditPanel.css';

interface StepEditPanelProps {
  step: StepData;
  agents: { id: string; name: string }[];
  allSteps?: { id: string; name: string; order: number }[];
  onUpdate: (data: {
    name?: string;
    description?: string;
    agentId?: string;
    numberOfReexecutions?: number;
    isQualityGate?: boolean;
    returnToStepId?: string;
    maxRetries?: number;
  }) => void;
  onClose: () => void;
  isPending: boolean;
}

export const StepEditPanel: React.FC<StepEditPanelProps> = ({
  step,
  agents,
  allSteps,
  onUpdate,
  onClose,
  isPending,
}) => {
  const [form, setForm] = useState({
    name: step.name,
    description: step.description || '',
    agentId: step.agentId || '',
    numberOfReexecutions: step.numberOfReexecutions || 0,
    isQualityGate: step.isQualityGate || false,
    returnToStepId: step.returnToStepId || '',
    maxRetries: step.maxRetries || 3,
  });

  useEffect(() => {
    setForm({
      name: step.name,
      description: step.description || '',
      agentId: step.agentId || '',
      numberOfReexecutions: step.numberOfReexecutions || 0,
      isQualityGate: step.isQualityGate || false,
      returnToStepId: step.returnToStepId || '',
      maxRetries: step.maxRetries || 3,
    });
  }, [step]);

  const isFirstOrLast = step.order === 0 || !allSteps?.some((s) => s.order > step.order);

  const handleSave = () => {
    onUpdate({
      name: form.name,
      description: form.description || undefined,
      agentId: form.agentId || undefined,
      numberOfReexecutions: form.numberOfReexecutions || undefined,
      isQualityGate: form.isQualityGate || undefined,
      returnToStepId: form.isQualityGate ? form.returnToStepId || undefined : undefined,
      maxRetries: form.isQualityGate ? form.maxRetries : undefined,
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
        {!isFirstOrLast && (
          <>
            <div className="step-edit-field">
              <span className="step-edit-label">Quality Gate</span>
              <input
                type="checkbox"
                checked={form.isQualityGate}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    isQualityGate: e.target.checked,
                    ...(!e.target.checked ? { returnToStepId: '', maxRetries: 3 } : {}),
                  }))
                }
              />
            </div>
            {form.isQualityGate && (
              <>
                <div className="step-edit-field">
                  <span className="step-edit-label">Retornar para</span>
                  <Select
                    fullWidth
                    value={form.returnToStepId}
                    onChange={(e) => setForm((f) => ({ ...f, returnToStepId: e.target.value }))}
                  >
                    <option value="">Selecione...</option>
                    {(allSteps || [])
                      .filter((s) => s.order < step.order && s.id !== step.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </Select>
                </div>
                <div className="step-edit-field">
                  <span className="step-edit-label">Máximo de tentativas</span>
                  <Input
                    type="number"
                    value={String(form.maxRetries)}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        maxRetries: Math.max(1, Math.min(10, Number(e.target.value))),
                      }))
                    }
                  />
                </div>
              </>
            )}
          </>
        )}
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
