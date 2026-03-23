import type React from 'react';
import { useState } from 'react';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { TabItem } from '../../molecules/TabItem/TabItem';
import { Toast } from '../../molecules/Toast/Toast';
import { CreateSkill } from './CreateSkill';
import { InstalledSkills } from './InstalledSkills';
import { SearchSkills } from './SearchSkills';
import { useSkillsDashboard } from './useSkillsDashboard';
import './SkillsDashboard.css';

type Tab = 'installed' | 'search' | 'create';

export const SkillsDashboard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Tab>('installed');
  const skills = useSkillsDashboard();

  return (
    <div className="lilka-skills-dash">
      <PanelHeader title="Skills & Ferramentas" icon="folder" />

      <div className="skills-tabs">
        <TabItem
          label="Instaladas"
          active={activeTab === 'installed'}
          onClick={() => setActiveTab('installed')}
        />
        <TabItem
          label="Buscar Online"
          active={activeTab === 'search'}
          onClick={() => setActiveTab('search')}
        />
        <TabItem
          label="Criar Nova"
          active={activeTab === 'create'}
          onClick={() => setActiveTab('create')}
        />
      </div>

      <div className="skills-body">
        {activeTab === 'installed' && (
          <InstalledSkills
            skills={skills.skills}
            isLoading={skills.isLoading}
            onDelete={skills.handleDelete}
          />
        )}

        {activeTab === 'search' && (
          <SearchSkills
            searchQuery={skills.searchQuery}
            searchResults={skills.searchResults}
            searching={skills.searching}
            searchError={skills.searchError}
            installing={skills.installing}
            onQueryChange={skills.setSearchQuery}
            onSearch={skills.handleSearch}
            onInstall={skills.handleInstall}
          />
        )}

        {activeTab === 'create' && (
          <CreateSkill isPending={skills.isCreatePending} onCreate={skills.handleCreate} />
        )}
      </div>
      {skills.toast && (
        <Toast message={skills.toast.message} type={skills.toast.type} onClose={skills.hideToast} />
      )}
    </div>
  );
};
