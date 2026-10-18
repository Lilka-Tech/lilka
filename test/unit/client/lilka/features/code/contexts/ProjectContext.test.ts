import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const projectContextSource = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/code/contexts/ProjectContext.tsx'), 'utf-8');
const brokerReviewWorkspaceSource = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx'), 'utf-8');
const useFileTreeSource = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/code/hooks/useFileTree.ts'), 'utf-8');

describe('ProjectContext project folder boundary', () => {
  it('isolates scoped projects from global localStorage', () => {
    const code = projectContextSource();
    expect(code).toContain('projectScopeId');
    expect(code).toContain('isProjectScoped');
    expect(code).toContain("useState(() => (isProjectScoped ? '' : readStoredProjectRoot()))");
    expect(code).toContain('if (isProjectScoped) return;');
  });

  it('validates configured roots through getFileStat before exposing projectRoot', () => {
    const code = projectContextSource();
    expect(code).toContain('filesystemRouter.getFileStat');
    expect(code).toContain("currentRootStatus === 'ready' ? resolvedProjectRoot : ''");
    expect(code).toContain("setProjectRootStatus('error')");
    expect(code).toContain("setProjectRootStatus('unconfigured')");
  });

  it('wires project-scoped Work review workspace to project container folder and scope id', () => {
    const code = brokerReviewWorkspaceSource();
    expect(code).toContain('projectFolderPath');
    expect(code).toContain('resolveCodeExplorerRoot');
    expect(code).toContain('workspaceBoundaryRoot={props.rootPath !== props.repositoryPath ? props.rootPath : props.projectFolderPath}');
    expect(code).toContain('projectScopeId={props.projectId}');
    expect(code).toContain("projectRootStatus === 'ready'");
  });

  it('reloads the explorer when the workspace root changes', () => {
    const code = useFileTreeSource();
    expect(code).toContain('useEffect(() => {');
    expect(code).toContain('void loadRoot();');
    expect(code).toContain('[loadRoot]');
  });
});
