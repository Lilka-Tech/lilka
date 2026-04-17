import { PanelHeader } from '@client/lilka/features/cowork/components/PanelHeader/PanelHeader';
import { useWorkspace } from '@client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import { useSkillsData } from '@client/lilka/features/cowork/hooks/useSkillsData';
import type React from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/ui/button';
import { Typography } from '@/client/lilka/components/ui/typography';

export const OnlineSkillDetailPage: React.FC = () => {
  const { selectedOnlineSkill, setActivePanel } = useWorkspace();
  const [installing, setInstalling] = useState(false);
  const { installSkill } = useSkillsData();

  if (!selectedOnlineSkill) {
    return (
      <div>
        <PanelHeader title="Skill Online" icon="sparkles" onBack={() => setActivePanel('SKILLS')} />
        <div className="p-[var(--spacing-6)] text-center">
          <Typography variant="body" color="surface-variant">
            Nenhuma skill selecionada.
          </Typography>
        </div>
      </div>
    );
  }

  const handleInstall = () => {
    setInstalling(true);
    installSkill.mutate(
      { repo: selectedOnlineSkill.repo },
      {
        onSuccess: () => {
          setInstalling(false);
          setActivePanel('SKILLS');
        },
        onError: () => setInstalling(false),
      },
    );
  };

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title={selectedOnlineSkill.name} icon="sparkles" onBack={() => setActivePanel('SKILLS')} />
      <div className="flex flex-1 flex-col gap-[var(--spacing-4)] p-[var(--spacing-6)]">
        <div>
          <Typography variant="label" color="surface-variant">
            Repositorio
          </Typography>
          <Typography variant="body" className="mt-[var(--spacing-1)] font-mono">
            {selectedOnlineSkill.repo}
          </Typography>
        </div>
        {selectedOnlineSkill.description && (
          <div>
            <Typography variant="label" color="surface-variant">
              Descricao
            </Typography>
            <Typography variant="body" className="mt-[var(--spacing-1)]">
              {selectedOnlineSkill.description}
            </Typography>
          </div>
        )}
        <div className="mt-[var(--spacing-4)]">
          <Button variant="primary" size="md" onClick={handleInstall} disabled={installing}>
            {installing ? 'Instalando...' : 'Instalar Skill'}
          </Button>
        </div>
      </div>
    </div>
  );
};
