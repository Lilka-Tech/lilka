import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { ProjectScrollSurface } from '../components/ProjectScrollSurface';
import { scrollToHarnessSection } from '../projectWorkspaceStorage';
import { ProjectHarnessSection } from './sections/ProjectHarnessSection';

/** Renders the "Harness" view directly. */
export function ProjectHarnessPage() {
  const location = useLocation();

  useEffect(() => {
    const sectionId = location.hash.replace(/^#/, '');
    if (!sectionId) return;
    const frame = window.requestAnimationFrame(() => scrollToHarnessSection(sectionId));
    return () => window.cancelAnimationFrame(frame);
  }, [location.hash]);

  return (
    <ProjectScrollSurface surfaceKey={location.pathname}>
      <ProjectHarnessSection />
    </ProjectScrollSurface>
  );
}
