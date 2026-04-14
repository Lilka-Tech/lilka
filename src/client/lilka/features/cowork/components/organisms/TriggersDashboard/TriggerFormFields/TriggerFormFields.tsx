import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Input } from '@/client/lilka/components/atoms/Input';
import { Select } from '@/client/lilka/components/atoms/Select';
import { trpc } from '@/client/lilka/service';
import type { CronTriggerForm, FileWatchTriggerForm, TriggerForm } from '../trigger-form.types';
import { DEFAULT_CRON_FORM, DEFAULT_FILE_WATCH_FORM } from '../trigger-form.types';

interface TriggerFormFieldsProps {
  form: TriggerForm;
  onChange: (form: TriggerForm) => void;
  agencies: Array<{ id: string; name: string }> | undefined;
}

export const TriggerFormFields: React.FC<TriggerFormFieldsProps> = ({
  form,
  onChange,
  agencies,
}) => {
  const [cronValidation, setCronValidation] = useState<{ valid: boolean } | null>(null);
  const cronDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { refetch: validateCron } = trpc.triggerRouter.validateCronExpression.useQuery(
    form.type === 'cron' ? form.cronExpression : '',
    { enabled: false },
  );

  const currentCronExpression = form.type === 'cron' ? form.cronExpression : '';
  const currentFormType = form.type;

  useEffect(() => {
    if (currentFormType !== 'cron' || !currentCronExpression) {
      setCronValidation(null);
      return;
    }
    if (cronDebounceRef.current) clearTimeout(cronDebounceRef.current);
    const timeout = setTimeout(async () => {
      const result = await validateCron();
      if (result.data) {
        setCronValidation(result.data);
      }
    }, 500);
    cronDebounceRef.current = timeout;
    return () => clearTimeout(timeout);
  }, [currentFormType, currentCronExpression, validateCron]);

  const handleTypeChange = (newType: 'file-watch' | 'cron') => {
    if (newType === form.type) return;
    if (newType === 'file-watch') {
      onChange({ ...DEFAULT_FILE_WATCH_FORM, agencyId: form.agencyId, isActive: form.isActive });
    } else {
      onChange({ ...DEFAULT_CRON_FORM, agencyId: form.agencyId, isActive: form.isActive });
    }
    setCronValidation(null);
  };

  const updateField = <K extends keyof FileWatchTriggerForm | keyof CronTriggerForm>(
    key: K,
    value: string | boolean,
  ) => {
    onChange({ ...form, [key]: value } as TriggerForm);
  };

  return (
    <div className="trigger-form-fields">
      <div className="trigger-type-selector">
        <button
          type="button"
          className={`trigger-type-btn ${form.type === 'file-watch' ? 'trigger-type-btn--active' : ''}`}
          onClick={() => handleTypeChange('file-watch')}
        >
          File Watch
        </button>
        <button
          type="button"
          className={`trigger-type-btn ${form.type === 'cron' ? 'trigger-type-btn--active' : ''}`}
          onClick={() => handleTypeChange('cron')}
        >
          Cron
        </button>
      </div>

      <div className="trigger-form-row">
        <span className="trigger-form-label">Agência</span>
        <Select
          fullWidth
          value={form.agencyId}
          onChange={(e) => updateField('agencyId', e.target.value)}
        >
          <option value="">Selecione...</option>
          {agencies?.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </div>

      {form.type === 'file-watch' && (
        <>
          <div className="trigger-form-row">
            <span className="trigger-form-label">Caminho da Pasta</span>
            <Input
              fullWidth
              value={form.folderPath}
              onChange={(e) => updateField('folderPath', e.target.value)}
            />
          </div>
          <div className="trigger-form-row">
            <span className="trigger-form-label">Padrão de Arquivo (regex)</span>
            <Input
              fullWidth
              value={form.filePattern}
              onChange={(e) => updateField('filePattern', e.target.value)}
              placeholder="Ex: \.csv$"
            />
          </div>
          <div className="trigger-form-checkboxes">
            <label className="trigger-checkbox">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => updateField('isActive', e.target.checked)}
              />
              Ativo
            </label>
            <label className="trigger-checkbox">
              <input
                type="checkbox"
                checked={form.watchForAdditions}
                onChange={(e) => updateField('watchForAdditions', e.target.checked)}
              />
              Observar adições
            </label>
            <label className="trigger-checkbox">
              <input
                type="checkbox"
                checked={form.watchForModifications}
                onChange={(e) => updateField('watchForModifications', e.target.checked)}
              />
              Observar modificações
            </label>
          </div>
        </>
      )}

      {form.type === 'cron' && (
        <>
          <div className="trigger-form-row">
            <span className="trigger-form-label">Expressão Cron</span>
            <Input
              fullWidth
              value={form.cronExpression}
              onChange={(e) => updateField('cronExpression', e.target.value)}
              placeholder="Ex: */5 * * * * (a cada 5 min)"
            />
            {cronValidation !== null && form.cronExpression && (
              <span
                className={`trigger-cron-validation ${cronValidation.valid ? 'trigger-cron-validation--valid' : 'trigger-cron-validation--invalid'}`}
              >
                {cronValidation.valid ? 'Expressão válida' : 'Expressão inválida'}
              </span>
            )}
          </div>
          <div className="trigger-form-row">
            <span className="trigger-form-label">Timezone (opcional)</span>
            <Input
              fullWidth
              value={form.timezone}
              onChange={(e) => updateField('timezone', e.target.value)}
              placeholder="Ex: America/Sao_Paulo"
            />
          </div>
          <div className="trigger-form-checkboxes">
            <label className="trigger-checkbox">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => updateField('isActive', e.target.checked)}
              />
              Ativo
            </label>
          </div>
        </>
      )}
    </div>
  );
};
