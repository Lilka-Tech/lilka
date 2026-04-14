import type React from 'react';
import type { IconProps } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { PanelHeader } from '../PanelHeader/PanelHeader';

interface DetailPageShellProps {
  title: string;
  icon: IconProps['name'];
  isSelected: boolean;
  isLoading: boolean;
  error: unknown;
  entityName: string;
  onBack?: () => void;
  wrapperClassName?: string;
  children: React.ReactNode;
}

export const DetailPageShell: React.FC<DetailPageShellProps> = ({
  title,
  icon,
  isSelected,
  isLoading,
  error,
  entityName,
  onBack,
  wrapperClassName,
  children,
}) => {
  if (!isSelected) {
    return (
      <div className={wrapperClassName}>
        <PanelHeader title={title} icon={icon} onBack={onBack} />
        <div style={{ padding: '2rem', textAlign: 'center' }}>
          <Typography variant="body" color="surface-variant">
            Selecione um {entityName} para ver os detalhes.
          </Typography>
        </div>
      </div>
    );
  }
  if (isLoading) {
    return (
      <div className={wrapperClassName}>
        <PanelHeader title={title} icon={icon} onBack={onBack} />
        <div style={{ padding: '2rem', textAlign: 'center' }}>
          <Typography variant="body" color="surface-variant">
            Carregando...
          </Typography>
        </div>
      </div>
    );
  }
  if (error) {
    return (
      <div className={wrapperClassName}>
        <PanelHeader title={title} icon={icon} onBack={onBack} />
        <div style={{ padding: '2rem', textAlign: 'center' }}>
          <Typography variant="body" color="error">
            Erro ao carregar {entityName}.
          </Typography>
        </div>
      </div>
    );
  }
  return <>{children}</>;
};
