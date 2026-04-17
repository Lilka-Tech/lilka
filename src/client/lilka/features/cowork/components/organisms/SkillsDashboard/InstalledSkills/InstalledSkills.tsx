import type React from 'react';
import { useCallback, useState } from 'react';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Button } from '@/client/lilka/components/ui/button';
import { useFilteredList } from '@/client/lilka/hooks/useFilteredList';
import { cn } from '@/client/lilka/lib/utils';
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

const CHIP_CLASS = cn(
  'inline-flex items-center justify-center px-3 py-1.5 text-xs font-medium font-sans',
  'rounded-sm border border-border bg-surface text-fg',
  'transition duration-fast ease-out',
  'hover:border-accent hover:text-accent hover:bg-accent/10',
);

const CHIPS_GRID = 'grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(140px,1fr))]';

export const InstalledSkills: React.FC<InstalledSkillsProps> = ({ skills, skillGroups, isLoading, onView, onCreateGroup, onDeleteGroup }) => {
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
    return <p className="m-0 font-editorial text-sm italic text-fg-muted">Carregando skills...</p>;
  }

  if (!skills || skills.length === 0) {
    return (
      <>
        <div className="mb-4 flex items-end gap-2 [&_.form-field]:flex-1">
          <FormField placeholder="Nome do novo grupo..." value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} />
          <Button variant="secondary" size="sm" onClick={handleCreateGroup} disabled={!newGroupName.trim()}>
            Criar Grupo
          </Button>
        </div>
        <p className="m-0 font-editorial text-sm italic text-fg-muted">Nenhuma skill instalada. Busque online ou crie uma nova.</p>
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
      <div className="mb-4 flex items-end gap-2 [&_.form-field]:flex-1">
        <FormField placeholder="Nome do novo grupo..." value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} />
        <Button variant="secondary" size="sm" onClick={handleCreateGroup} disabled={!newGroupName.trim()}>
          Criar Grupo
        </Button>
      </div>

      <FormField placeholder="Buscar skill por nome..." value={search} onChange={(e) => setSearch(e.target.value)} />

      {filteredGroups.map((group) => (
        <section key={group.id} className="flex flex-col gap-3 border-b border-border py-4 last:border-0">
          <div className="flex items-center justify-between">
            <h3 className="m-0 font-display text-lg text-fg">{group.name}</h3>
            <Button variant="ghost" size="sm" onClick={() => onDeleteGroup(group.id)} className="text-[var(--error)]">
              Excluir Grupo
            </Button>
          </div>
          <div className={CHIPS_GRID}>
            {group.skills.map((skill) => (
              <button key={skill.id} type="button" className={CHIP_CLASS} onClick={() => onView(skill.id)} title={skill.description || 'Sem descrição'}>
                {skill.name}
              </button>
            ))}
            {group.skills.length === 0 && <p className="m-0 font-editorial text-sm italic text-fg-muted">Grupo vazio</p>}
          </div>
        </section>
      ))}

      {ungroupedSkills.length > 0 && (
        <section className="flex flex-col gap-3 border-b border-border py-4 last:border-0">
          <h3 className="m-0 font-display text-lg text-fg">Sem grupo</h3>
          <div className={CHIPS_GRID}>
            {ungroupedSkills.map((skill) => (
              <button key={skill.id} type="button" className={CHIP_CLASS} onClick={() => onView(skill.id)} title={skill.description || 'Sem descrição'}>
                {skill.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {filteredGroups.length === 0 && ungroupedSkills.length === 0 && (
        <p className="m-0 font-editorial text-sm italic text-fg-muted">Nenhuma skill encontrada.</p>
      )}
    </>
  );
};
