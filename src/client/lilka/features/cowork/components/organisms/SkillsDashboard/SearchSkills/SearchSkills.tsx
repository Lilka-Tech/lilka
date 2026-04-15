import type React from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Button } from '@/client/lilka/components/ui/button';
import { skillCardChip, skillsChipsGrid, skillsSearch, skillsSearchBar } from '../skills-styles';
import type { OnlineSkill } from '../types';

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
    <div className={skillsSearch}>
      <div className={skillsSearchBar}>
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
        <div className={skillsChipsGrid}>
          {searchResults.map((skill) => (
            <button
              key={skill.repo}
              type="button"
              className={skillCardChip}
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
