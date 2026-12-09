import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';

export interface HomeProjectEntry {
  id?: string;
  name: string;
  path: string;
  subprojects: string[];
}

const linkStyle: CSSProperties = {
  fontSize: 12,
  padding: '4px 10px',
  borderRadius: 999,
  border: '1px solid var(--lk-divider)',
  color: 'var(--lk-fg-2)',
  textDecoration: 'none',
  whiteSpace: 'nowrap',
};

/** Quick project access in the Home strip, backed by `~/.agents/projects.yaml`. */
export function HomeProjectCatalog({ projects }: { projects: HomeProjectEntry[] }) {
  return (
    <>
      {projects.map((project) => (
        <Link
          key={project.id ?? project.path}
          to={project.id ? `/projects/${project.id}/work` : '/projects'}
          style={linkStyle}
          title={project.path}
          data-project-entry
        >
          {project.name}
          {project.subprojects.length > 0 ? ` · ${project.subprojects.length}` : ''}
        </Link>
      ))}
    </>
  );
}
