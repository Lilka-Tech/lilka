import type React from 'react';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Button } from '@/client/lilka/components/ui/button';
import { cn } from '@/client/lilka/lib/utils';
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

const CHIP_CLASS = cn(
  'inline-flex items-center justify-center px-3 py-1.5 text-xs font-medium font-sans',
  'rounded-sm border border-border bg-surface text-fg',
  'transition duration-fast ease-out',
  'hover:border-accent hover:text-accent hover:bg-accent/10',
);

const CHIPS_GRID = 'grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(140px,1fr))]';

export const SearchSkills: React.FC<SearchSkillsProps> = ({ searchQuery, searchResults, searching, searchError, onQueryChange, onSearch, onView }) => {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end gap-3 [&>.lilka-form-field]:flex-1">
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

      {searchError && <p className="m-0 font-editorial text-sm italic text-[var(--error)]">{searchError}</p>}

      {searchResults.length > 0 ? (
        <div className={CHIPS_GRID}>
          {searchResults.map((skill) => (
            <button key={skill.repo} type="button" className={CHIP_CLASS} onClick={() => onView(skill)} title={skill.description || skill.repo}>
              {skill.name}
            </button>
          ))}
        </div>
      ) : (
        !searching &&
        !searchError && <p className="m-0 font-editorial text-sm italic text-fg-muted">Digite uma palavra-chave e clique em Buscar para encontrar skills.</p>
      )}
    </div>
  );
};
