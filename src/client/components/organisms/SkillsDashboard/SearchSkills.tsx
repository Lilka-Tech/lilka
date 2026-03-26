import type React from 'react';
import { useState } from 'react';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { FormField } from '../../molecules/FormField/FormField';
import type { OnlineSkill } from './types';

interface SearchSkillsProps {
  searchQuery: string;
  searchResults: OnlineSkill[];
  searching: boolean;
  searchError: string;
  installing: string | null;
  onQueryChange: (query: string) => void;
  onSearch: () => void;
  onInstall: (skill: OnlineSkill) => void;
}

export const SearchSkills: React.FC<SearchSkillsProps> = ({
  searchQuery,
  searchResults,
  searching,
  searchError,
  installing,
  onQueryChange,
  onSearch,
  onInstall,
}) => {
  const [expandedRepo, setExpandedRepo] = useState<string | null>(null);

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
          {searchResults.map((skill) => {
            const isExpanded = expandedRepo === skill.repo;
            return (
              <div key={skill.repo} className={`skill-search-chip ${isExpanded ? 'skill-search-chip--expanded' : ''}`}>
                <button
                  type="button"
                  className="skill-search-chip__name"
                  onClick={() => setExpandedRepo(isExpanded ? null : skill.repo)}
                >
                  {skill.name}
                </button>
                {isExpanded && (
                  <div className="skill-search-chip__detail">
                    <span className="skill-search-chip__repo">{skill.repo}</span>
                    {skill.description && <span className="skill-search-chip__desc">{skill.description}</span>}
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onInstall(skill)}
                      disabled={installing === skill.repo}
                    >
                      {installing === skill.repo ? 'Instalando...' : 'Instalar'}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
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
