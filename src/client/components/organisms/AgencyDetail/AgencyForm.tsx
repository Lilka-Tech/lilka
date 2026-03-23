import type React from 'react';
import { Button } from '../../atoms/Button/Button';
import { FormField } from '../../molecules/FormField/FormField';

interface AgencyFormData {
  name: string;
  description: string;
  outputPath: string;
  parentAgencyId: string;
  triggerFolder: string;
  enableDirectChat: boolean;
}

interface AgencyFormProps {
  data: AgencyFormData;
  isEditing: boolean;
  onChange: (field: keyof AgencyFormData, value: string | boolean) => void;
  onSave: () => void;
  onCancel: () => void;
  isSaving: boolean;
  parentAgencies?: { id: string; name: string }[];
}

export const AgencyForm: React.FC<AgencyFormProps> = ({
  data,
  isEditing,
  onChange,
  onSave,
  onCancel,
  isSaving,
  parentAgencies: _parentAgencies = [],
}) => {
  if (!isEditing) return null;

  return (
    <div className="agency-form">
      <FormField
        label="Nome"
        value={data.name}
        onChange={(e) => onChange('name', e.target.value)}
        placeholder="Nome da agência"
      />
      <FormField
        label="Descrição"
        value={data.description}
        onChange={(e) => onChange('description', e.target.value)}
        placeholder="Descrição da agência"
      />
      <FormField
        label="Caminho de Saída"
        value={data.outputPath}
        onChange={(e) => onChange('outputPath', e.target.value)}
        placeholder="/caminho/para/saida"
      />
      <FormField
        label="Pasta de Trigger"
        value={data.triggerFolder}
        onChange={(e) => onChange('triggerFolder', e.target.value)}
        placeholder="/caminho/para/trigger"
      />
      <FormField
        label="Habilitar Chat Direto"
        type="checkbox"
        checked={data.enableDirectChat}
        onChange={(e) => onChange('enableDirectChat', e.target.checked)}
      />
      <div className="agency-form-actions">
        <Button variant="secondary" onClick={onCancel}>
          Cancelar
        </Button>
        <Button variant="primary" onClick={onSave} disabled={isSaving}>
          {isSaving ? 'Salvando...' : 'Salvar'}
        </Button>
      </div>
    </div>
  );
};
