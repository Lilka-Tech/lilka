import { projectSurfaceContainerStyle, projectSurfaceContentStyle } from '../harnessUiShared';
import { ProjectHarnessSection } from './sections/ProjectHarnessSection';

/** Renders the "Harness" view directly. */
export function ProjectHarnessPage() {
  return (
    <div style={projectSurfaceContainerStyle}>
      <div style={projectSurfaceContentStyle}>
        <ProjectHarnessSection />
      </div>
    </div>
  );
}
