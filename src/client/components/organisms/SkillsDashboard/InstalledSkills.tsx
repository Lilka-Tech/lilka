import type React from 'react';

import { Typography } from '../../atoms/Typography/Typography';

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
    <div className="skills-chips-grid">
      {skills.map((skill) => (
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
    </div>
  );
};
