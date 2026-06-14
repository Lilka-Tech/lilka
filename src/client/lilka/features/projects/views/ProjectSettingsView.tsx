import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ShareProjectBanner } from '../components/ShareProjectBanner';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useProjectMembership } from '../hooks/useProjectMembership';
import { useProjectPolicy } from '../hooks/useProjectPolicy';

const bodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  maxWidth: 760,
};

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  minWidth: 0,
};

export function ProjectSettingsView() {
  const { projectId, project, remoteId, isShared } = useActiveProject();
  const { policy, isLoading, updatePolicy, isUpdating, updateError } = useProjectPolicy(remoteId, isShared);
  const { isOwner } = useProjectMembership(remoteId, isShared);

  const [allowMemberDownload, setAllowMemberDownload] = useState(false);
  const [redactSecretsOnShare, setRedactSecretsOnShare] = useState(true);

  useEffect(() => {
    if (!policy) return;
    setAllowMemberDownload(policy.defaultAllowMemberDownload);
    setRedactSecretsOnShare(policy.redactSecretsOnShare ?? true);
  }, [policy]);

  const savePolicy = () => {
    updatePolicy({
      defaultAllowMemberDownload: allowMemberDownload,
      redactSecretsOnShare,
    });
  };

  return (
    <div style={bodyStyle}>
      <div>
        <div style={{ fontSize: 15, fontWeight: 700 }}>Configurações do projeto</div>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 2 }}>Políticas de compartilhamento.</div>
      </div>

      {!isShared ? <ShareProjectBanner projectId={projectId} projectName={project?.name ?? 'Projeto'} /> : null}

      {!isOwner ? (
        <EmptyState
          icon="Settings"
          title="Somente o owner pode editar políticas"
          description="Você pode visualizar as regras atuais abaixo."
          density="inline"
        />
      ) : null}

      <div style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="Settings" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
          <div style={{ fontSize: 13, fontWeight: 650 }}>Política de compartilhamento</div>
        </div>
        {isLoading ? <InlineStatus compact>Carregando política remota.</InlineStatus> : null}

        <div style={rowStyle}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Permitir download por membros</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Quando desligado, apenas o owner vê o botão de instalar.</div>
          </div>
          <Toggle
            on={allowMemberDownload}
            disabled={!isOwner || isUpdating || !isShared}
            onChange={setAllowMemberDownload}
            ariaLabel="Permitir download por membros"
          />
        </div>

        <div style={rowStyle}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Redigir segredos ao compartilhar</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Remove valores sensíveis de MCPs publicados.</div>
          </div>
          <Toggle
            on={redactSecretsOnShare}
            disabled={!isOwner || isUpdating || !isShared}
            onChange={setRedactSecretsOnShare}
            ariaLabel="Redigir segredos ao compartilhar"
          />
        </div>

        {isOwner && isShared ? (
          <Button size="sm" onClick={savePolicy} disabled={isUpdating}>
            Salvar política
          </Button>
        ) : null}
        {updateError ? (
          <InlineStatus tone="error" compact>
            {updateError.message}
          </InlineStatus>
        ) : null}
      </div>

      <div style={cardStyle}>
        <div style={{ fontSize: 13, fontWeight: 650 }}>Compartilhamento</div>
        <InlineStatus compact role="note">
          {isShared ? `Projeto sincronizado (remoteId: ${remoteId}).` : 'Projeto local — compartilhe para habilitar a aba Capabilities.'}
        </InlineStatus>
      </div>
    </div>
  );
}
