import type React from 'react';
import { useCallback, useState } from 'react';
import { TabItem } from '@/client/lilka/components/molecules/TabItem';
import { ToastRenderer } from '@/client/lilka/components/molecules/Toast';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { CreateSkill } from './CreateSkill';
import { InstalledSkills } from './InstalledSkills';
import { SearchSkills } from './SearchSkills';
import { skillsBody, skillsRoot } from './skills-styles';
import { useSkillsDashboard } from './useSkillsDashboard';

type Tab = 'installed' | 'search' | 'create';

export const SkillsDashboard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Tab>('installed');
  const skills = useSkillsDashboard();
  const { setActivePanel, setSelectedOnlineSkill, openSidebarWithPrompt } = useWorkspace();

  const handleAssistCreate = useCallback(() => {
    // Trailing space intentional: positions cursor for the user to complete the skill name
    openSidebarWithPrompt('Use a skill create-skill para que possamos criar uma skill de ');
  }, [openSidebarWithPrompt]);

  const handleViewOnlineSkill = (skill: { name: string; description?: string; repo: string }) => {
    setSelectedOnlineSkill(skill);
    setActivePanel('ONLINE_SKILL_DETAIL');
  };

  return (
    <div className={skillsRoot}>
      <PanelHeader title="Skills" icon="sparkles">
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
      </PanelHeader>

      <div className={skillsBody}>
        {activeTab === 'installed' && (
          <InstalledSkills
            skills={skills.skills}
            skillGroups={skills.skillGroups}
            isLoading={skills.isLoading}
            onView={skills.handleView}
            onCreateGroup={skills.handleCreateGroup}
            onDeleteGroup={skills.handleDeleteGroup}
          />
        )}

        {activeTab === 'search' && (
          <SearchSkills
            searchQuery={skills.searchQuery}
            searchResults={skills.searchResults}
            searching={skills.searching}
            searchError={skills.searchError}
            onQueryChange={skills.setSearchQuery}
            onSearch={skills.handleSearch}
            onView={handleViewOnlineSkill}
          />
        )}

        {activeTab === 'create' && (
          <CreateSkill
            isPending={skills.isCreatePending}
            onCreate={skills.handleCreate}
            onAssistCreate={handleAssistCreate}
            skillGroups={skills.skillGroups as any}
          />
        )}
      </div>
      <ToastRenderer toast={skills.toast} hideToast={skills.hideToast} />
    </div>
  );
};
