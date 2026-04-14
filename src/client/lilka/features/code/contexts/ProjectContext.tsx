import { createContext, type ReactNode, useContext, useState } from 'react';

interface ProjectContextValue {
  projectRoot: string;
  setProjectRoot: (path: string) => void;
  projectName: string;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projectRoot, setProjectRoot] = useState('');
  const projectName = projectRoot ? projectRoot.split('/').pop() || '' : '';
  return (
    <ProjectContext.Provider value={{ projectRoot, setProjectRoot, projectName }}>
      {children}
    </ProjectContext.Provider>
  );
}

export function useProject() {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProject must be used within ProjectProvider');
  return ctx;
}
