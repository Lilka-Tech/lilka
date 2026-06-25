import { createContext, type ReactNode, useContext, useState } from 'react';

const CODE_PROJECT_ROOT_KEY = 'lilka:code:projectRoot';

interface ProjectContextValue {
  projectRoot: string;
  setProjectRoot: (path: string) => void;
  projectName: string;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

function readStoredProjectRoot(): string {
  try {
    return localStorage.getItem(CODE_PROJECT_ROOT_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeStoredProjectRoot(path: string): void {
  try {
    if (path) localStorage.setItem(CODE_PROJECT_ROOT_KEY, path);
    else localStorage.removeItem(CODE_PROJECT_ROOT_KEY);
  } catch {
    /* ignore storage failures */
  }
}

export function ProjectProvider({ children, overrideProjectRoot }: { children: ReactNode; overrideProjectRoot?: string }) {
  const [projectRootState, setProjectRootState] = useState(readStoredProjectRoot);
  const setProjectRoot = (path: string) => {
    setProjectRootState(path);
    if (overrideProjectRoot === undefined) {
      writeStoredProjectRoot(path);
    }
  };
  const projectRoot = overrideProjectRoot !== undefined ? overrideProjectRoot : projectRootState;
  const projectName = projectRoot ? projectRoot.split('/').pop() || '' : '';
  return <ProjectContext.Provider value={{ projectRoot, setProjectRoot, projectName }}>{children}</ProjectContext.Provider>;
}

export function useProject() {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProject must be used within ProjectProvider');
  return ctx;
}
