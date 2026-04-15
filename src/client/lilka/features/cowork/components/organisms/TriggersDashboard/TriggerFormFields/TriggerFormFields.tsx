import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Select } from '@/client/lilka/components/molecules/Select';
import { Input } from '@/client/lilka/components/ui/input';
import { cn } from '@/client/lilka/lib/utils';
import { trpc } from '@/client/lilka/service';
import type { CronTriggerForm, FileWatchTriggerForm, TriggerForm } from '../trigger-form.types';
import { DEFAULT_CRON_FORM, DEFAULT_FILE_WATCH_FORM } from '../trigger-form.types';
import {
  triggerCheckbox,
  triggerCronValidation,
  triggerCronValidationInvalid,
  triggerCronValidationValid,
  triggerFormCheckboxes,
  triggerFormFields,
  triggerFormLabel,
  triggerFormRow,
  triggerTypeBtn,
  triggerTypeBtnActive,
  triggerTypeSelector,
} from '../triggers-styles';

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
    <div className={triggerFormFields}>
      <div className={triggerTypeSelector}>
        <button
          type="button"
          className={cn(triggerTypeBtn, form.type === 'file-watch' && triggerTypeBtnActive)}
          onClick={() => handleTypeChange('file-watch')}
        >
          File Watch
        </button>
        <button
          type="button"
          className={cn(triggerTypeBtn, form.type === 'cron' && triggerTypeBtnActive)}
          onClick={() => handleTypeChange('cron')}
        >
          Cron
        </button>
      </div>

      <div className={triggerFormRow}>
        <span className={triggerFormLabel}>Agência</span>
        <Select
          fullWidth
          value={form.agencyId}
          onValueChange={(val) => updateField('agencyId', val)}
          placeholder="Selecione..."
          options={(agencies ?? []).map((a) => ({ value: a.id, label: a.name }))}
        />
      </div>

      {form.type === 'file-watch' && (
        <>
          <div className={triggerFormRow}>
            <span className={triggerFormLabel}>Caminho da Pasta</span>
            <Input
              fullWidth
              value={form.folderPath}
              onChange={(e) => updateField('folderPath', e.target.value)}
            />
          </div>
          <div className={triggerFormRow}>
            <span className={triggerFormLabel}>Padrão de Arquivo (regex)</span>
            <Input
              fullWidth
              value={form.filePattern}
              onChange={(e) => updateField('filePattern', e.target.value)}
              placeholder="Ex: \.csv$"
            />
          </div>
          <div className={triggerFormCheckboxes}>
            <label className={triggerCheckbox}>
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => updateField('isActive', e.target.checked)}
              />
              Ativo
            </label>
            <label className={triggerCheckbox}>
              <input
                type="checkbox"
                checked={form.watchForAdditions}
                onChange={(e) => updateField('watchForAdditions', e.target.checked)}
              />
              Observar adições
            </label>
            <label className={triggerCheckbox}>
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
          <div className={triggerFormRow}>
            <span className={triggerFormLabel}>Expressão Cron</span>
            <Input
              fullWidth
              value={form.cronExpression}
              onChange={(e) => updateField('cronExpression', e.target.value)}
              placeholder="Ex: */5 * * * * (a cada 5 min)"
            />
            {cronValidation !== null && form.cronExpression && (
              <span
                className={cn(
                  triggerCronValidation,
                  cronValidation.valid ? triggerCronValidationValid : triggerCronValidationInvalid,
                )}
              >
                {cronValidation.valid ? 'Expressão válida' : 'Expressão inválida'}
              </span>
            )}
          </div>
          <div className={triggerFormRow}>
            <span className={triggerFormLabel}>Timezone (opcional)</span>
            <Input
              fullWidth
              value={form.timezone}
              onChange={(e) => updateField('timezone', e.target.value)}
              placeholder="Ex: America/Sao_Paulo"
            />
          </div>
          <div className={triggerFormCheckboxes}>
            <label className={triggerCheckbox}>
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
