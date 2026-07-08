import { useLocation } from 'react-router-dom';
import { ProjectScrollSurface } from '../components/ProjectScrollSurface';
import { ProjectHarnessSection } from './sections/ProjectHarnessSection';

/** Renders the "Harness" view directly. */
export function ProjectHarnessPage() {
  const location = useLocation();

  return (
    <ProjectScrollSurface surfaceKey={location.pathname}>
      <ProjectHarnessSection />
    </ProjectScrollSurface>
  );
}
