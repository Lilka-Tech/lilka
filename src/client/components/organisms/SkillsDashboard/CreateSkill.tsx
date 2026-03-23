import type React from 'react';
import { useState } from 'react';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { FormField } from '../../molecules/FormField/FormField';

interface CreateSkillForm {
  name: string;
  description: string;
  promptTemplate: string;
}

interface CreateSkillProps {
  isPending: boolean;
  onCreate: (form: CreateSkillForm) => void;
}

export const CreateSkill: React.FC<CreateSkillProps> = ({ isPending, onCreate }) => {
  const [form, setForm] = useState<CreateSkillForm>({
    name: '',
    description: '',
    promptTemplate: '',
  });

  const handleChange =
    (field: keyof CreateSkillForm) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setForm((prev) => ({ ...prev, [field]: e.target.value }));
    };

  const handleCreate = () => {
    if (!form.name.trim() || !form.promptTemplate.trim()) return;
    onCreate(form);
  };

  const handleClear = () => {
    setForm({ name: '', description: '', promptTemplate: '' });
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
          <label>
            <Typography variant="label" className="field-label">
              Prompt Template
            </Typography>
            <textarea
              className="lilka-textarea skill-template-textarea"
              placeholder={'Você é um especialista em...\n\nInstruções...'}
              value={form.promptTemplate}
              onChange={handleChange('promptTemplate')}
              rows={12}
            />
          </label>
        </div>
      </div>

      <div className="skills-create-actions">
        <Button variant="secondary" onClick={handleClear}>
          Limpar
        </Button>
        <Button
          variant="primary"
          onClick={handleCreate}
          disabled={isPending || !form.name.trim() || !form.promptTemplate.trim()}
        >
          {isPending ? 'Criando...' : 'Criar Skill'}
        </Button>
      </div>
    </div>
  );
};
