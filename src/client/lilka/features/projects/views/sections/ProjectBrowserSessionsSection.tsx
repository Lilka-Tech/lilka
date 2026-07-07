import type { CSSProperties } from 'react';
import { BrowserSessionsView } from '@/client/lilka/features/console/views/BrowserSessionsView';

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
};

export function ProjectBrowserSessionsSection() {
  return (
    <div style={sectionStyle}>
      <BrowserSessionsView />
    </div>
  );
}
