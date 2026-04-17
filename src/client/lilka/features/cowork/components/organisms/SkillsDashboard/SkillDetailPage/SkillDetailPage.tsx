import { PanelHeader } from '@client/lilka/features/cowork/components/PanelHeader/PanelHeader';
import { useWorkspace } from '@client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import { useSkillsData } from '@client/lilka/features/cowork/hooks/useSkillsData';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';
import { Button } from '@/client/lilka/components/ui/button';
import { Typography } from '@/client/lilka/components/ui/typography';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import { useDebouncedCallback } from '@/client/lilka/hooks/useDebounce';
import { cn } from '@/client/lilka/lib/utils';
import { SkillIDE } from '../SkillIDE';
import {
  skillDangerZone,
  skillDangerZoneContent,
  skillDangerZoneInfo,
  skillDangerZoneTitle,
  skillEditBody,
  skillEditFields,
  skillsBody,
  skillsRoot,
} from '../skills-styles';

export const SkillDetailPage: React.FC = () => {
  const { selectedSkillId, setActivePanel } = useWorkspace();
  const { skill, skillGroups, isLoading, updateSkill, deleteSkillFile, utils } = useSkillsData(selectedSkillId ?? undefined);
  const { toast, showError, showSuccess, hideToast } = useToast();
  const { confirm, dialogProps } = useConfirm();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupId, setGroupId] = useState<string | null>(null);

  useEffect(() => {
    if (skill) {
      setName(skill.name || '');
      setDescription(skill.description || '');
      setGroupId((skill as { groupId?: string | null }).groupId ?? null);
    }
  }, [skill]);

  const debouncedSave = useDebouncedCallback((field: string, value: string) => {
    if (selectedSkillId) {
      updateSkill.mutate(
        { id: selectedSkillId, [field]: value },
        {
          onSuccess: () => utils.skillGroupRouter.querySkillGroups.invalidate(),
          onError: (err) => showError(`Erro ao salvar: ${err.message}`),
        },
      );
    }
  });

  const handleNameChange = useCallback(
    (value: string) => {
      setName(value);
      if (value.trim()) debouncedSave('name', value);
    },
    [debouncedSave],
  );

  const handleDescriptionChange = useCallback(
    (value: string) => {
      setDescription(value);
      if (value.trim()) debouncedSave('description', value);
    },
    [debouncedSave],
  );

  const handleGroupChange = useCallback(
    (value: string) => {
      const newGroupId = value === '' ? null : value;
      setGroupId(newGroupId);
      if (selectedSkillId) {
        updateSkill.mutate(
          { id: selectedSkillId, groupId: newGroupId },
          {
            onSuccess: () => utils.skillGroupRouter.querySkillGroups.invalidate(),
            onError: (err) => showError(`Erro ao salvar: ${err.message}`),
          },
        );
      }
    },
    [selectedSkillId, updateSkill, utils, showError],
  );

  const handleDelete = async () => {
    if (!selectedSkillId) return;
    const confirmed = await confirm({
      title: 'Excluir Skill',
      message: 'Tem certeza que deseja excluir esta skill? Essa ação não pode ser desfeita.',
      confirmLabel: 'Excluir',
    });
    if (confirmed)
      deleteSkillFile.mutate(
        { id: selectedSkillId },
        {
          onSuccess: () => {
            showSuccess('Skill excluída.');
            setActivePanel('SKILLS');
          },
          onError: (err) => showError(`Erro ao excluir: ${err.message}`),
        },
      );
  };

  if (isLoading) {
    return (
      <div className={skillsRoot}>
        <PanelHeader title="Skill" icon="sparkles" onBack={() => setActivePanel('SKILLS')} />
        <div className={skillsBody}>
          <Typography variant="body" color="surface-variant">
            Carregando...
          </Typography>
        </div>
      </div>
    );
  }

  if (!skill) {
    return (
      <div className={skillsRoot}>
        <PanelHeader title="Skill" icon="sparkles" onBack={() => setActivePanel('SKILLS')} />
        <div className={skillsBody}>
          <Typography variant="body" color="surface-variant">
            Skill não encontrada.
          </Typography>
        </div>
      </div>
    );
  }

  return (
    <div className={skillsRoot}>
      <PanelHeader title={skill.name} icon="sparkles" onBack={() => setActivePanel('SKILLS')} />
      <div className={cn(skillsBody, skillEditBody)}>
        <div className={skillEditFields}>
          <FormField label="Nome" id="skill-name" value={name} onChange={(e) => handleNameChange(e.target.value)} />
          <FormField label="Descrição" id="skill-description" value={description} onChange={(e) => handleDescriptionChange(e.target.value)} />
          <div className="form-field">
            <label className="form-field__label" htmlFor="skill-group">
              Grupo
            </label>
            <select id="skill-group" className="form-field__input" value={groupId ?? ''} onChange={(e) => handleGroupChange(e.target.value)}>
              <option value="">Sem grupo</option>
              {(skillGroups ?? []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {selectedSkillId && <SkillIDE skillId={selectedSkillId} />}

        {/* Danger Zone */}
        <div className={skillDangerZone}>
          <Typography variant="label" className={skillDangerZoneTitle}>
            Zona de Perigo
          </Typography>
          <div className={skillDangerZoneContent}>
            <div className={skillDangerZoneInfo}>
              <Typography variant="body">Excluir esta skill</Typography>
              <Typography variant="label" color="surface-variant">
                Esta ação é permanente e remove o arquivo da skill.
              </Typography>
            </div>
            <Button variant="danger" size="sm" onClick={handleDelete}>
              Excluir Skill
            </Button>
          </div>
        </div>
      </div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
      <ConfirmDialog {...dialogProps} />
    </div>
  );
};
