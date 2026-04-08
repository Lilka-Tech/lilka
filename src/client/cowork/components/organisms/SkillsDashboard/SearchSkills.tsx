import type React from 'react';
import { Button } from '@/client/shared/components/atoms/Button';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { FormField } from '@/client/shared/components/molecules/FormField';
import type { OnlineSkill } from './types';

interface SearchSkillsProps {
  searchQuery: string;
  searchResults: OnlineSkill[];
  searching: boolean;
  searchError: string;
  onQueryChange: (query: string) => void;
  onSearch: () => void;
  onView: (skill: OnlineSkill) => void;
}

export const SearchSkills: React.FC<SearchSkillsProps> = ({
  searchQuery,
  searchResults,
  searching,
  searchError,
  onQueryChange,
  onSearch,
  onView,
}) => {
  return (
    <div className="skills-search">
      <div className="skills-search-bar">
        <FormField
          label=""
          placeholder="Buscar skills (ex: github, database, frontend)"
          value={searchQuery}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onSearch()}
        />
        <Button variant="primary" onClick={onSearch} disabled={searching || !searchQuery.trim()}>
          {searching ? 'Buscando...' : 'Buscar'}
        </Button>
      </div>

      {searchError && (
        <Typography variant="body" color="error">
          {searchError}
        </Typography>
      )}

      {searchResults.length > 0 ? (
        <div className="skills-chips-grid">
          {searchResults.map((skill) => (
            <button
              key={skill.repo}
              type="button"
              className="skill-card-chip"
              onClick={() => onView(skill)}
              title={skill.description || skill.repo}
            >
              {skill.name}
            </button>
          ))}
        </div>
      ) : (
        !searching &&
        !searchError && (
          <Typography variant="body" color="surface-variant">
            Digite uma palavra-chave e clique em Buscar para encontrar skills.
          </Typography>
        )
      )}
    </div>
  );
};
