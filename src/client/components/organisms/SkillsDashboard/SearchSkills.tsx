import type React from 'react';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { FormField } from '../../molecules/FormField/FormField';

interface OnlineSkill {
  name: string;
  description?: string;
  repo: string;
}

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
        <Typography variant="body" color="error" className="skills-search-error">
          {searchError}
        </Typography>
      )}

      {searchResults.length > 0 ? (
        <div className="skills-search-results">
          {searchResults.map((skill) => (
            <div key={skill.repo} className="search-result-item">
              <div className="search-result-info">
                <Typography variant="body" className="search-result-name">
                  {skill.name}
                </Typography>
                <Typography variant="label" color="surface-variant">
                  {skill.repo}
                </Typography>
                {skill.description && (
                  <Typography
                    variant="label"
                    color="surface-variant"
                    className="search-result-desc"
                  >
                    {skill.description}
                  </Typography>
                )}
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onInstall(skill)}
                disabled={installing === skill.repo}
              >
                {installing === skill.repo ? 'Instalando...' : 'Instalar'}
              </Button>
            </div>
          ))}
        </div>
      ) : (
        !searching &&
        !searchError && (
          <div className="skills-empty">
            <Typography variant="body" color="surface-variant">
              Digite uma palavra-chave e clique em Buscar para encontrar skills.
            </Typography>
          </div>
        )
      )}
    </div>
  );
};
