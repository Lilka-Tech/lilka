import type React from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import type { CreateSkillForm } from './types';

interface CreateSkillProps {
  isPending: boolean;
  onCreate: (form: CreateSkillForm & { groupId?: string }) => void;
  onAssistCreate: () => void;
  skillGroups?: { id: string; name: string }[];
}

export const CreateSkill: React.FC<CreateSkillProps> = ({
  isPending,
  onCreate,
  onAssistCreate,
  skillGroups,
}) => {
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
      <div
        className="skills-create-cta"
        role="button"
        tabIndex={0}
        aria-label="Criar skill com ajuda do agente"
        onClick={onAssistCreate}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onAssistCreate();
          }
        }}
      >
        <div className="skills-create-cta__icon">
          <Icon name="bot" size={24} />
        </div>
        <div className="skills-create-cta__content">
          <Typography variant="body" className="skills-create-cta__title">
            Crie skills com ajuda do agente
          </Typography>
          <Typography variant="label" color="surface-variant">
            O assistente lateral te guia no processo, gerando skills de maior qualidade com prompts
            otimizados.
          </Typography>
        </div>
        <Icon name="chevron-right" size={16} className="skills-create-cta__arrow" />
      </div>

      <div className="skills-create-divider">
        <span>Ou crie manualmente</span>
      </div>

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
          <label className="form-field__label" htmlFor="create-skill-group">
            Grupo (opcional)
          </label>
          <select
            id="create-skill-group"
            className="form-field__input"
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
          >
            <option value="">Sem grupo</option>
            {(skillGroups ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="skills-create-actions">
        <Button variant="secondary" onClick={handleClear}>
          Limpar
        </Button>
        <Button variant="primary" onClick={handleCreate} disabled={isPending || !form.name.trim()}>
          {isPending ? 'Criando...' : 'Criar Skill'}
        </Button>
      </div>
    </div>
  );
};
