import type React from 'react';

import { Typography } from '../../atoms/Typography/Typography';
import { Card } from '../../molecules/Card/Card';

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
    <div className="skills-list">
      {skills.map((skill) => (
        <Card key={skill.id} variant="outlined" onClick={() => onView(skill.id)}>
          <Typography variant="title">{skill.name}</Typography>
          <Typography variant="body" color="surface-variant">
            {skill.description || 'Sem descrição'}
          </Typography>
        </Card>
      ))}
    </div>
  );
};
