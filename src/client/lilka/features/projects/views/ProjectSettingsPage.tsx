import type { CSSProperties } from 'react';
import { ProjectGeneralSection } from './sections/ProjectGeneralSection';

const containerStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  padding: 20,
};

/** Renders the "Gerenciar" (general settings) view directly. */
export function ProjectSettingsPage() {
  return (
    <div style={containerStyle}>
      <ProjectGeneralSection />
    </div>
  );
}
