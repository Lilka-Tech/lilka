import { projectSurfaceContainerStyle, projectSurfaceContentStyle } from '../harnessUiShared';
import { ProjectGeneralSection } from './sections/ProjectGeneralSection';

/** Renders the "Gerenciar" (general settings) view directly. */
export function ProjectSettingsPage() {
  return (
    <div style={projectSurfaceContainerStyle}>
      <div style={projectSurfaceContentStyle}>
        <ProjectGeneralSection />
      </div>
    </div>
  );
}
