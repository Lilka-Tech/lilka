import { PanelHeader } from '@client/lilka/features/cowork/components/PanelHeader/PanelHeader';
import { useWorkspace } from '@client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import type React from 'react';
import { useState } from 'react';
import { Typography } from '@/client/lilka/components/ui/typography';
import { Button } from '@/client/lilka/components/ui/button';
import { useSkillsData } from '@client/lilka/features/cowork/hooks/useSkillsData';

export const OnlineSkillDetailPage: React.FC = () => {
  const { selectedOnlineSkill, setActivePanel } = useWorkspace();
  const [installing, setInstalling] = useState(false);
  const { installSkill } = useSkillsData();

  if (!selectedOnlineSkill) {
    return (
      <div>
        <PanelHeader title="Skill Online" icon="sparkles" onBack={() => setActivePanel('SKILLS')} />
        <div style={{ padding: 'var(--spacing-6)', textAlign: 'center' }}>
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
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PanelHeader title={selectedOnlineSkill.name} icon="sparkles" onBack={() => setActivePanel('SKILLS')} />
      <div
        style={{
          flex: 1,
          padding: 'var(--spacing-6)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--spacing-4)',
        }}
      >
        <div>
          <Typography variant="label" color="surface-variant">
            Repositorio
          </Typography>
          <Typography variant="body" style={{ fontFamily: 'monospace', marginTop: 'var(--spacing-1)' }}>
            {selectedOnlineSkill.repo}
          </Typography>
        </div>
        {selectedOnlineSkill.description && (
          <div>
            <Typography variant="label" color="surface-variant">
              Descricao
            </Typography>
            <Typography variant="body" style={{ marginTop: 'var(--spacing-1)' }}>
              {selectedOnlineSkill.description}
            </Typography>
          </div>
        )}
        <div style={{ marginTop: 'var(--spacing-4)' }}>
          <Button variant="primary" size="md" onClick={handleInstall} disabled={installing}>
            {installing ? 'Instalando...' : 'Instalar Skill'}
          </Button>
        </div>
      </div>
    </div>
  );
};
