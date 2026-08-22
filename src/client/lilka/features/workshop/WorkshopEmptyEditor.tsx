import type { CSSProperties } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { WORKSHOP_RESOURCE_TYPES, type WorkshopResourceType } from './workshop.types';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  background: 'var(--lk-bg-2)',
};

interface WorkshopEmptyEditorProps {
  resourceType: WorkshopResourceType;
}

export function WorkshopEmptyEditor({ resourceType }: WorkshopEmptyEditorProps) {
  const config = WORKSHOP_RESOURCE_TYPES.find((t) => t.id === resourceType) ?? WORKSHOP_RESOURCE_TYPES[0];

  return (
    <div style={rootStyle}>
      <EmptyState
        icon={config.icon as IconName}
        title={`Selecione um ${config.labelSingular.toLowerCase()}`}
        description={`Escolha um item na lista à esquerda para visualizar e editar.`}
        density="fill"
      />
    </div>
  );
}
