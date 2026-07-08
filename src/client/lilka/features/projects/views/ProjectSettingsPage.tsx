import { useLocation } from 'react-router-dom';
import { ProjectScrollSurface } from '../components/ProjectScrollSurface';
import { ProjectGeneralSection } from './sections/ProjectGeneralSection';

/** Renders the "Gerenciar" (general settings) view directly. */
export function ProjectSettingsPage() {
  const location = useLocation();

  return (
    <ProjectScrollSurface surfaceKey={location.pathname}>
      <ProjectGeneralSection />
    </ProjectScrollSurface>
  );
}
