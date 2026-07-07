import type { CSSProperties } from 'react';
import { ImprovementsView } from '@/client/lilka/features/console/views/ImprovementsView';

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
};

export function ProjectImprovementsSection() {
  return (
    <div style={sectionStyle}>
      <ImprovementsView />
    </div>
  );
}
