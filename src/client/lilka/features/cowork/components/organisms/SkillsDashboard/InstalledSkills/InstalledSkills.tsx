import type React from 'react';
import { useCallback, useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Button } from '@/client/lilka/components/ui/button';
import { useFilteredList } from '@/client/lilka/hooks/useFilteredList';
import { skillCardChip, skillGroupCreateRow, skillsChipsGrid } from '../skills-styles';
import type { SkillGroup } from '../types';

interface Skill {
  id: string;
  name: string;
  description?: string;
  groupId?: string | null;
}

interface InstalledSkillsProps {
  skills: Skill[] | undefined;
  skillGroups: SkillGroup[] | undefined;
  isLoading: boolean;
  onView: (id: string) => void;
  onCreateGroup: (name: string) => void;
  onDeleteGroup: (id: string) => void;
}

export const InstalledSkills: React.FC<InstalledSkillsProps> = ({
  skills,
  skillGroups,
  isLoading,
  onView,
  onCreateGroup,
  onDeleteGroup,
}) => {
  const [newGroupName, setNewGroupName] = useState('');
  const { filtered, search, setSearch } = useFilteredList({
    items: skills,
    searchFields: ['name'],
  });

  const handleCreateGroup = useCallback(() => {
    if (!newGroupName.trim()) return;
    onCreateGroup(newGroupName.trim());
    setNewGroupName('');
  }, [newGroupName, onCreateGroup]);

  if (isLoading) {
    return (
      <Typography variant="body" color="surface-variant">
        Carregando skills...
      </Typography>
    );
  }

  if (!skills || skills.length === 0) {
    return (
      <>
        <div className={skillGroupCreateRow}>
          <FormField
            placeholder="Nome do novo grupo..."
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={handleCreateGroup}
            disabled={!newGroupName.trim()}
          >
            Criar Grupo
          </Button>
        </div>
        <Typography variant="body" color="surface-variant">
          Nenhuma skill instalada. Busque online ou crie uma nova.
        </Typography>
      </>
    );
  }

  const groups = skillGroups ?? [];
  const groupedSkillIds = new Set(groups.flatMap((g) => g.skills.map((s) => s.id)));
  const ungroupedSkills = filtered.filter((s) => !groupedSkillIds.has(s.id));
  const filteredGroups = groups
    .map((g) => ({
      ...g,
      skills: g.skills.filter((gs) => filtered.some((fs) => fs.id === gs.id)),
    }))
    .filter((g) => g.skills.length > 0 || !search.trim());

  return (
    <>
      <div className={skillGroupCreateRow}>
        <FormField
          placeholder="Nome do novo grupo..."
          value={newGroupName}
          onChange={(e) => setNewGroupName(e.target.value)}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={handleCreateGroup}
          disabled={!newGroupName.trim()}
        >
          Criar Grupo
        </Button>
      </div>

      <FormField
        placeholder="Buscar skill por nome..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {filteredGroups.map((group) => (
        <div key={group.id} className="tool-group-section">
          <div className="tool-group-header">
            <Typography variant="subtitle">{group.name}</Typography>
            <div className="tool-group-actions">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onDeleteGroup(group.id)}
                style={{ color: 'var(--error)' }}
              >
                Excluir Grupo
              </Button>
            </div>
          </div>
          <div className={skillsChipsGrid}>
            {group.skills.map((skill) => (
              <button
                key={skill.id}
                type="button"
                className={skillCardChip}
                onClick={() => onView(skill.id)}
                title={skill.description || 'Sem descricao'}
              >
                {skill.name}
              </button>
            ))}
            {group.skills.length === 0 && (
              <Typography variant="body" color="surface-variant">
                Grupo vazio
              </Typography>
            )}
          </div>
        </div>
      ))}

      {ungroupedSkills.length > 0 && (
        <div className="tool-group-section">
          <div className="tool-group-header">
            <Typography variant="subtitle">Sem grupo</Typography>
          </div>
          <div className={skillsChipsGrid}>
            {ungroupedSkills.map((skill) => (
              <button
                key={skill.id}
                type="button"
                className={skillCardChip}
                onClick={() => onView(skill.id)}
                title={skill.description || 'Sem descricao'}
              >
                {skill.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {filteredGroups.length === 0 && ungroupedSkills.length === 0 && (
        <Typography variant="body" color="surface-variant">
          Nenhuma skill encontrada.
        </Typography>
      )}
    </>
  );
};
