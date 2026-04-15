import { useMemo, useState } from 'react';
import { SearchableSelect } from '@/client/lilka/components/molecules/SearchableSelect';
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

  return (
    <div className="entity-picker">
      <div className="entity-picker__tabs">
        <button
          type="button"
          className={`entity-picker__tab ${activeTab === 'agent' ? 'entity-picker__tab--active' : ''}`}
          onClick={() => handleTabChange('agent')}
        >
          Agents
        </button>
        <button
          type="button"
          className={`entity-picker__tab ${activeTab === 'agency' ? 'entity-picker__tab--active' : ''}`}
          onClick={() => handleTabChange('agency')}
        >
          Agencies
        </button>
      </div>
      <div className="entity-picker__select-wrapper">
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
