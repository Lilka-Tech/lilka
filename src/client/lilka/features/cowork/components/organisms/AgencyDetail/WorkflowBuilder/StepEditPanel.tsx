import type React from 'react';
import { useEffect, useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Select } from '@/client/lilka/components/molecules/Select';
import { Button } from '@/client/lilka/components/ui/button';
import { Input } from '@/client/lilka/components/ui/input';
import { cn } from '@/client/lilka/lib/utils';
import type { StepData } from './useWorkflowSteps';

const panel = cn(
  'p-[var(--spacing-6)] border border-[var(--outline-variant)]',
  'rounded-[var(--radius-md)] bg-[var(--surface-container-low)]',
  'min-w-[520px]',
);

const header = 'flex justify-between items-center mb-[var(--spacing-4)]';
const fieldsGrid = 'grid grid-cols-2 gap-[var(--spacing-3)]';
const field = 'flex flex-col gap-[var(--spacing-1)]';
const fieldFull = 'col-[1/-1]';
const label = 'text-sm text-[var(--on-surface-variant)]';
const textarea = cn(
  'w-full min-h-[100px] p-[var(--spacing-2)]',
  'border border-[var(--outline-variant)] rounded-sm',
  'bg-[var(--surface-container)] text-[var(--on-surface)]',
  'font-sans text-sm resize-y',
  'focus:outline-2 focus:outline-[hsl(var(--primary))] focus:[outline-offset:-1px]',
);
const actions = 'flex gap-[var(--spacing-2)] mt-[var(--spacing-4)]';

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
    <div className={panel}>
      <div className={header}>
        <Typography variant="title">Editar Step</Typography>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Fechar
        </Button>
      </div>
      <div className={fieldsGrid}>
        <div className={field}>
          <span className={label}>Nome</span>
          <Input
            fullWidth
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
        </div>
        <div className={cn(field, fieldFull)}>
          <span className={label}>Descrição</span>
          <textarea
            className={textarea}
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            rows={5}
          />
        </div>
        <div className={field}>
          <span className={label}>Agente</span>
          <Select
            fullWidth
            value={form.agentId}
            onValueChange={(val) => setForm((f) => ({ ...f, agentId: val }))}
            placeholder="Nenhum"
            options={agents.map((a) => ({ value: a.id, label: a.name }))}
          />
        </div>
        <div className={field}>
          <span className={label}>Re-execu&#231;&#245;es</span>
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
            <div className={field}>
              <span className={label}>Quality Gate</span>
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
                <div className={field}>
                  <span className={label}>Retornar para</span>
                  <Select
                    fullWidth
                    value={form.returnToStepId}
                    onValueChange={(val) => setForm((f) => ({ ...f, returnToStepId: val }))}
                    placeholder="Selecione..."
                    options={(allSteps || [])
                      .filter((s) => s.order < step.order && s.id !== step.id)
                      .map((s) => ({ value: s.id, label: s.name }))}
                  />
                </div>
                <div className={field}>
                  <span className={label}>Máximo de tentativas</span>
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
      <div className={actions}>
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
