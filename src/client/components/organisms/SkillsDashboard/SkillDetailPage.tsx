import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { trpc } from '../../../service';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { FormField } from '../../molecules/FormField/FormField';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { Toast, useToast } from '../../molecules/Toast/Toast';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './SkillsDashboard.css';

export const SkillDetailPage: React.FC = () => {
  const { selectedSkillId, setActivePanel } = useWorkspace();
  const utils = trpc.useUtils();
  const { toast, showError, showSuccess, hideToast } = useToast();

  const { data: skill, isLoading } = trpc.skillRouter.querySkillById.useQuery(
    selectedSkillId || '',
    { enabled: !!selectedSkillId },
  );

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [promptTemplate, setPromptTemplate] = useState('');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (skill) {
      setName(skill.name || '');
      setDescription(skill.description || '');
      setPromptTemplate(skill.promptTemplate || '');
    }
  }, [skill]);

  const updateSkill = trpc.skillRouter.updateSkill.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
      utils.skillRouter.querySkillById.invalidate(selectedSkillId || '');
    },
    onError: (err) => showError(`Erro ao salvar: ${err.message}`),
  });

  const deleteSkill = trpc.skillRouter.deleteSkillFile.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
      showSuccess('Skill excluída.');
      setActivePanel('SKILLS');
    },
    onError: (err) => showError(`Erro ao excluir: ${err.message}`),
  });

  const autoSave = (field: string, value: string) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      if (selectedSkillId) {
        updateSkill.mutate({ id: selectedSkillId, [field]: value });
      }
    }, 800);
  };

  const handleNameChange = (value: string) => {
    setName(value);
    if (value.trim()) autoSave('name', value);
  };

  const handleDescriptionChange = (value: string) => {
    setDescription(value);
    if (value.trim()) autoSave('description', value);
  };

  const handlePromptTemplateChange = (value: string) => {
    setPromptTemplate(value);
    if (value.trim()) autoSave('promptTemplate', value);
  };

  const handleDelete = () => {
    if (!selectedSkillId) return;
    if (confirm('Tem certeza que deseja excluir esta skill? Essa ação não pode ser desfeita.')) {
      deleteSkill.mutate({ id: selectedSkillId });
    }
  };

  if (isLoading) {
    return (
      <div className="lilka-skills-dash">
        <PanelHeader title="Skill" icon="sparkles" onBack={() => setActivePanel('SKILLS')} />
        <div className="skills-body">
          <Typography variant="body" color="surface-variant">
            Carregando...
          </Typography>
        </div>
      </div>
    );
  }

  if (!skill) {
    return (
      <div className="lilka-skills-dash">
        <PanelHeader title="Skill" icon="sparkles" onBack={() => setActivePanel('SKILLS')} />
        <div className="skills-body">
          <Typography variant="body" color="surface-variant">
            Skill não encontrada.
          </Typography>
        </div>
      </div>
    );
  }

  return (
    <div className="lilka-skills-dash">
      <PanelHeader
        title={skill.name}
        icon="sparkles"
        onBack={() => setActivePanel('SKILLS')}
      />
      <div className="skills-body skill-edit-body">
        <div className="skill-edit-fields">
          <FormField
            label="Nome"
            id="skill-name"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
          />
          <FormField
            label="Descrição"
            id="skill-description"
            value={description}
            onChange={(e) => handleDescriptionChange(e.target.value)}
          />
        </div>

        <div className="skill-edit-template">
          <Typography variant="label" color="surface-variant">
            Prompt Template (Markdown)
          </Typography>
          <textarea
            className="skill-template-editor"
            value={promptTemplate}
            onChange={(e) => handlePromptTemplateChange(e.target.value)}
            placeholder="Escreva o template da skill em Markdown. Use variáveis como {{input}} para dados dinâmicos."
          />
        </div>

        {/* Danger Zone */}
        <div className="skill-danger-zone">
          <Typography variant="label" className="skill-danger-zone__title">
            Zona de Perigo
          </Typography>
          <div className="skill-danger-zone__content">
            <div className="skill-danger-zone__info">
              <Typography variant="body">Excluir esta skill</Typography>
              <Typography variant="label" color="surface-variant">
                Esta ação é permanente e remove o arquivo da skill.
              </Typography>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleDelete}
              style={{
                color: 'var(--error)',
                border: '1px solid var(--error)',
                flexShrink: 0,
              }}
            >
              Excluir Skill
            </Button>
          </div>
        </div>
      </div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
};
