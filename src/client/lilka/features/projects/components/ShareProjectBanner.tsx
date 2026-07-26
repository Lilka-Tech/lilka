import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { projectHarnessPath } from '../projectWorkspaceStorage';

const bannerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  flexWrap: 'wrap',
  padding: '10px 14px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  minWidth: 0,
};

const textStyle: CSSProperties = {
  flex: '1 1 220px',
  minWidth: 0,
  fontSize: 12.5,
  color: 'var(--lk-fg-2)',
  lineHeight: 1.45,
};

export interface ShareProjectBannerProps {
  projectId: string;
  projectName: string;
}

export function ShareProjectBanner({ projectId, projectName }: ShareProjectBannerProps) {
  const navigate = useNavigate();

  return (
    <div style={bannerStyle} role="note" aria-label="Projeto local">
      <Icon name="FolderOpen" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
      <div style={textStyle}>
        <strong style={{ color: 'var(--lk-fg)' }}>{projectName}</strong> ainda é local neste dispositivo. Compartilhe o projeto para distribuir providers para a
        equipe.
      </div>
      <Button size="sm" variant="ghost" onClick={() => navigate(projectHarnessPath(projectId, { section: 'harness-team' }))}>
        Configurar compartilhamento
      </Button>
    </div>
  );
}
