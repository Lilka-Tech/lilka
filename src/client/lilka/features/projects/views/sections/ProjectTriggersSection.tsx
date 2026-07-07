import type { CSSProperties } from 'react';
import { TriggersView } from '@/client/lilka/features/console/views/TriggersView';

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
};

export function ProjectTriggersSection() {
  return (
    <div style={sectionStyle}>
      <TriggersView />
    </div>
  );
}
