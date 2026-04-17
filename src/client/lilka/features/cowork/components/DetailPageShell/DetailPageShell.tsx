import type React from 'react';
import { Icon, type IconProps } from '@/client/lilka/components/ui/icon';
import { cn } from '@/client/lilka/lib/utils';

interface DetailPageShellProps {
  title: string;
  subtitle?: string;
  icon: IconProps['name'];
  isSelected: boolean;
  isLoading: boolean;
  error: unknown;
  entityName: string;
  onBack?: () => void;
  wrapperClassName?: string;
  children: React.ReactNode;
}

const EditorialHeader: React.FC<{
  title: string;
  subtitle?: string;
  icon: IconProps['name'];
  onBack?: () => void;
}> = ({ title, subtitle, icon, onBack }) => (
  <header className="flex shrink-0 flex-col gap-2 border-b border-border px-6 py-6 md:px-8 md:py-10">
    <div className="flex items-center gap-3">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Voltar"
          className="flex h-8 w-8 items-center justify-center rounded-sm border border-border text-fg-muted transition duration-fast ease-out hover:border-border-strong hover:text-fg"
        >
          <Icon name="arrow-left" size={16} />
        </button>
      )}
      <Icon name={icon} size={20} className="text-fg-muted" />
      <h1 className="m-0 font-display text-2xl leading-tight text-fg md:text-3xl">{title}</h1>
    </div>
    {subtitle && <p className="m-0 pl-0 font-editorial text-sm italic text-fg-muted md:pl-9">{subtitle}</p>}
  </header>
);

const StatusSlot: React.FC<{ children: React.ReactNode; tone?: 'muted' | 'error' }> = ({ children, tone = 'muted' }) => (
  <div className="flex flex-1 items-center justify-center px-6 py-16">
    <p className={cn('m-0 font-editorial text-sm italic', tone === 'error' ? 'text-[var(--error)]' : 'text-fg-muted')}>{children}</p>
  </div>
);

export const DetailPageShell: React.FC<DetailPageShellProps> = ({
  title,
  subtitle,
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
      <div className={cn('flex h-full flex-1 flex-col', wrapperClassName)}>
        <EditorialHeader title={title} subtitle={subtitle} icon={icon} onBack={onBack} />
        <StatusSlot>Selecione um {entityName} para ver os detalhes.</StatusSlot>
      </div>
    );
  }
  if (isLoading) {
    return (
      <div className={cn('flex h-full flex-1 flex-col', wrapperClassName)}>
        <EditorialHeader title={title} subtitle={subtitle} icon={icon} onBack={onBack} />
        <StatusSlot>Carregando...</StatusSlot>
      </div>
    );
  }
  if (error) {
    return (
      <div className={cn('flex h-full flex-1 flex-col', wrapperClassName)}>
        <EditorialHeader title={title} subtitle={subtitle} icon={icon} onBack={onBack} />
        <StatusSlot tone="error">Erro ao carregar {entityName}.</StatusSlot>
      </div>
    );
  }
  return <>{children}</>;
};
