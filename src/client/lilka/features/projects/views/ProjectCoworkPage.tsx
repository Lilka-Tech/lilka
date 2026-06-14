import { CoworkPage } from '@/client/lilka/features/cowork/CoworkPage';
import { useActiveProject } from '../contexts/ActiveProjectContext';

export function ProjectCoworkPage() {
  const { scope } = useActiveProject();
  if (!scope) return null;
  return <CoworkPage projectScope={scope} />;
}
