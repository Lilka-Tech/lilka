import { useMemo, useState } from 'react';
import { SearchableSelect } from '@/client/lilka/components/molecules/SearchableSelect';
import { cn } from '@/client/lilka/lib/utils';
import { trpc } from '@/client/lilka/service';

export type EntityType = 'agent' | 'agency';

export interface EntitySelection {
  type: EntityType;
  id: string;
  name: string;
}

interface EntityPickerProps {
  selection: EntitySelection | null;
  onSelect: (selection: EntitySelection | null) => void;
}

export function EntityPicker({ selection, onSelect }: EntityPickerProps) {
  const [activeTab, setActiveTab] = useState<EntityType>(selection?.type ?? 'agent');
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();

  const handleTabChange = (tab: EntityType) => {
    setActiveTab(tab);
    onSelect(null);
  };

  const handleChange = (id: string) => {
    if (!id) {
      onSelect(null);
      return;
    }

    if (activeTab === 'agent') {
      const agent = agents?.find((a) => a.id === id);
      if (agent) onSelect({ type: 'agent', id: agent.id, name: agent.name });
    } else {
      const agency = agencies?.find((a) => a.id === id);
      if (agency) onSelect({ type: 'agency', id: agency.id, name: agency.name });
    }
  };

  const options = useMemo(() => {
    if (activeTab === 'agent') {
      return (agents ?? []).map((a) => ({ value: a.id, label: a.name }));
    }
    return (agencies ?? []).map((a) => ({ value: a.id, label: a.name }));
  }, [activeTab, agents, agencies]);

  const currentId = selection?.type === activeTab ? selection.id : '';

  const tabClass = (isActive: boolean) =>
    cn(
      'cursor-pointer border-none bg-transparent px-1.5 py-[2px] font-[var(--font-family-base)] text-[10px] font-medium text-[color:var(--on-surface-variant)] [transition:background_var(--transition-fast),color_var(--transition-fast)]',
      'hover:bg-[color:var(--surface-container-high)]',
      isActive && 'bg-[color:var(--surface-container-highest)] text-[color:var(--on-surface)]',
    );

  return (
    <div className="flex items-center gap-2 border-b border-[color:var(--outline-variant)] px-2 py-1.5">
      <div className="flex flex-shrink-0 gap-0 overflow-hidden rounded-[var(--radius-sm)] border border-[color:var(--outline-variant)]">
        <button
          type="button"
          className={tabClass(activeTab === 'agent')}
          onClick={() => handleTabChange('agent')}
        >
          Agents
        </button>
        <button
          type="button"
          className={tabClass(activeTab === 'agency')}
          onClick={() => handleTabChange('agency')}
        >
          Agencies
        </button>
      </div>
      <div className="min-w-0 flex-1">
        <SearchableSelect
          options={options}
          value={currentId}
          onChange={handleChange}
          placeholder={activeTab === 'agent' ? 'Select an agent...' : 'Select an agency...'}
          searchPlaceholder="Buscar..."
          fullWidth
        />
      </div>
    </div>
  );
}
