import type React from 'react';
import { useState } from 'react';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { FormField } from '../../molecules/FormField/FormField';
import type { CreateSkillForm } from './types';



interface CreateSkillProps {
  isPending: boolean;
  onCreate: (form: CreateSkillForm & { groupId?: string }) => void;
  skillGroups?: { id: string; name: string }[];
}

export const CreateSkill: React.FC<CreateSkillProps> = ({ isPending, onCreate, skillGroups }) => {
  const [form, setForm] = useState<CreateSkillForm>({
    name: '',
    description: '',
  });
  const [groupId, setGroupId] = useState('');

  const handleChange =
    (field: keyof CreateSkillForm) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setForm((prev) => ({ ...prev, [field]: e.target.value }));
    };

  const handleCreate = () => {
    if (!form.name.trim()) return;
    onCreate({ ...form, groupId: groupId || undefined });
  };

  const handleClear = () => {
    setForm({ name: '', description: '' });
    setGroupId('');
  };

  return (
    <div className="skills-create">
      <Typography variant="body" color="surface-variant" className="skills-create-hint">
        Crie uma skill local. O arquivo será salvo em <code>~/.agents/skills/</code> e ficará
        disponível automaticamente.
      </Typography>

      <div className="skills-form">
        <FormField
          label="Nome da Skill"
          placeholder="minha-skill"
          value={form.name}
          onChange={handleChange('name')}
          helperText="Nome único (sem espaços, use hífens)"
        />
        <FormField
          label="Descrição"
          placeholder="O que essa skill faz..."
          value={form.description}
          onChange={handleChange('description')}
        />
        <div className="form-field">
          <label className="form-field__label" htmlFor="create-skill-group">Grupo (opcional)</label>
          <select
            id="create-skill-group"
            className="form-field__input"
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
          >
            <option value="">Sem grupo</option>
            {(skillGroups ?? []).map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="skills-create-actions">
        <Button variant="secondary" onClick={handleClear}>
          Limpar
        </Button>
        <Button
          variant="primary"
          onClick={handleCreate}
          disabled={isPending || !form.name.trim()}
        >
          {isPending ? 'Criando...' : 'Criar Skill'}
        </Button>
      </div>
    </div>
  );
};
