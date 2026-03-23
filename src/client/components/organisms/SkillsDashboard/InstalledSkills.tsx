import type React from 'react';

import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';

interface Skill {
  id: string;
  name: string;
  description?: string;
}

interface InstalledSkillsProps {
  skills: Skill[] | undefined;
  isLoading: boolean;
  onDelete: (id: string, name: string) => void;
}

export const InstalledSkills: React.FC<InstalledSkillsProps> = ({
  skills,
  isLoading,
  onDelete,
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
      <div className="skills-empty">
        <Typography variant="body" color="surface-variant">
          Nenhuma skill instalada. Busque online ou crie uma nova.
        </Typography>
      </div>
    );
  }

  return (
    <div className="skills-grid">
      {skills.map((skill) => (
        <div key={skill.id} className="skill-card">
          <div className="skill-card-body">
            <div className="skill-card-title-row">
              <Typography variant="title" className="skill-card-name">
                {skill.name}
              </Typography>
              <button
                type="button"
                className="skill-delete-btn"
                onClick={() => onDelete(skill.id, skill.name)}
                aria-label="Excluir skill"
              >
                <Icon name="x" size={14} />
              </button>
            </div>
            <Typography variant="label" color="surface-variant" className="skill-card-desc">
              {skill.description || 'Sem descrição'}
            </Typography>
          </div>
        </div>
      ))}
    </div>
  );
};
