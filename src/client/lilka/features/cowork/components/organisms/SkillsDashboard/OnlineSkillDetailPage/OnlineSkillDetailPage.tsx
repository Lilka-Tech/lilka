import { PanelHeader } from '@client/lilka/features/cowork/components/molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '@client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import type React from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { trpc } from '@/client/lilka/service';

export const OnlineSkillDetailPage: React.FC = () => {
  const { selectedOnlineSkill, setActivePanel } = useWorkspace();
  const [installing, setInstalling] = useState(false);
  const utils = trpc.useUtils();

  const installSkill = trpc.skillRouter.installSkill.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
      setInstalling(false);
      setActivePanel('SKILLS');
    },
    onError: () => setInstalling(false),
  });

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
    installSkill.mutate({ repo: selectedOnlineSkill.repo });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PanelHeader
        title={selectedOnlineSkill.name}
        icon="sparkles"
        onBack={() => setActivePanel('SKILLS')}
      />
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
          <Typography
            variant="body"
            style={{ fontFamily: 'monospace', marginTop: 'var(--spacing-1)' }}
          >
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
