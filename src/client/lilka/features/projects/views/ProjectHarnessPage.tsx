import type { CSSProperties } from 'react';
import { ProjectHarnessSection } from './sections/ProjectHarnessSection';

const containerStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  padding: 20,
};

/** Renders the "Harness" view directly. */
export function ProjectHarnessPage() {
  return (
    <div style={containerStyle}>
      <ProjectHarnessSection />
    </div>
  );
}
