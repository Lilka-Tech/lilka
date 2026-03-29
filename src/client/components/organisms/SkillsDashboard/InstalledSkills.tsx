import type React from 'react';

import { useFilteredList } from '../../../hooks/useFilteredList';
import { Typography } from '../../atoms/Typography/Typography';
import { FormField } from '../../molecules/FormField/FormField';

interface Skill {
  id: string;
  name: string;
  description?: string;
}

interface InstalledSkillsProps {
  skills: Skill[] | undefined;
  isLoading: boolean;
  onView: (id: string) => void;
}

export const InstalledSkills: React.FC<InstalledSkillsProps> = ({
  skills,
  isLoading,
  onView,
}) => {
  const { filtered, search, setSearch } = useFilteredList({
    items: skills,
    searchFields: ['name'],
  });

  if (isLoading) {
    return (
      <Typography variant="body" color="surface-variant">
        Carregando skills...
      </Typography>
    );
  }

  if (!skills || skills.length === 0) {
    return (
      <Typography variant="body" color="surface-variant">
        Nenhuma skill instalada. Busque online ou crie uma nova.
      </Typography>
    );
  }

  return (
    <>
      <FormField
        placeholder="Buscar skill por nome..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="skills-chips-grid">
        {filtered.map((skill) => (
          <button
            key={skill.id}
            type="button"
            className="skill-card-chip"
            onClick={() => onView(skill.id)}
            title={skill.description || 'Sem descricao'}
          >
            {skill.name}
          </button>
        ))}
        {filtered.length === 0 && (
          <Typography variant="body" color="surface-variant">
            Nenhuma skill encontrada.
          </Typography>
        )}
      </div>
    </>
  );
};
