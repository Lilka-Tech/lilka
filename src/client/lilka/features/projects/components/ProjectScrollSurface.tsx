import type { ReactNode } from 'react';
import { projectSurfaceContainerStyle, projectSurfaceContentStyle } from '../harnessUiShared';

interface ProjectScrollSurfaceProps {
  children: ReactNode;
  /** Remounts the scroll container so each surface opens at the top. */
  surfaceKey: string;
}

/** Scrollable project surface that always opens at the top instead of restoring an old offset. */
export function ProjectScrollSurface({ children, surfaceKey }: ProjectScrollSurfaceProps) {
  return (
    <div key={surfaceKey} className="lk-project-scroll-surface" style={projectSurfaceContainerStyle}>
      <div style={projectSurfaceContentStyle}>{children}</div>
    </div>
  );
}
