import type React from 'react';
import { Input } from '@/client/shared/components/atoms/Input';
import { Select } from '@/client/shared/components/atoms/Select';
import type { TriggerForm } from './trigger-form.types';

interface TriggerFormFieldsProps {
  form: TriggerForm;
  onChange: (update: Partial<TriggerForm>) => void;
  agencies: Array<{ id: string; name: string }> | undefined;
}

export const TriggerFormFields: React.FC<TriggerFormFieldsProps> = ({ form, onChange, agencies }) => {
  return (
    <div className="trigger-form-fields">
      <div className="trigger-form-row">
        <span className="trigger-form-label">Caminho da Pasta</span>
        <Input
          fullWidth
          value={form.folderPath}
          onChange={(e) => onChange({ folderPath: e.target.value })}
        />
      </div>
      <div className="trigger-form-row">
        <span className="trigger-form-label">Agência</span>
        <Select
          fullWidth
          value={form.agencyId}
          onChange={(e) => onChange({ agencyId: e.target.value })}
        >
          <option value="">Selecione...</option>
          {agencies?.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="trigger-form-row">
        <span className="trigger-form-label">Padrão de Arquivo (regex)</span>
        <Input
          fullWidth
          value={form.filePattern}
          onChange={(e) => onChange({ filePattern: e.target.value })}
          placeholder="Ex: \.csv$"
        />
      </div>
      <div className="trigger-form-checkboxes">
        <label className="trigger-checkbox">
          <input
            type="checkbox"
            checked={form.isActive}
            onChange={(e) => onChange({ isActive: e.target.checked })}
          />
          Ativo
        </label>
        <label className="trigger-checkbox">
          <input
            type="checkbox"
            checked={form.watchForAdditions}
            onChange={(e) => onChange({ watchForAdditions: e.target.checked })}
          />
          Observar adições
        </label>
        <label className="trigger-checkbox">
          <input
            type="checkbox"
            checked={form.watchForModifications}
            onChange={(e) => onChange({ watchForModifications: e.target.checked })}
          />
          Observar modificações
        </label>
      </div>
    </div>
  );
};
