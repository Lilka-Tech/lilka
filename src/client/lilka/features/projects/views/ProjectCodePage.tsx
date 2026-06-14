import { CodePage } from '@/client/lilka/features/code/CodePage';
import { useActiveProject } from '../contexts/ActiveProjectContext';

export function ProjectCodePage() {
  const { scope } = useActiveProject();
  if (!scope) return null;
  return <CodePage projectScope={scope} />;
}
