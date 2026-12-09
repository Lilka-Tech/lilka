import type { CSSProperties } from 'react';
import { hookOwner, ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { MemoryHooksPanel } from '@/client/lilka/features/hooks/MemoryHooksPanel';

const stackStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 16 };

/** Project-level lifecycle hooks, including the `.agents/hooks` YAML projection. */
export function HarnessHooksContent({ projectId }: { projectId: string }) {
  return (
    <div style={stackStyle}>
      <MemoryHooksPanel projectId={projectId} />
      <ScopedHookConfiguration owner={hookOwner('project', projectId)} inheritedScopes={['user']} />
    </div>
  );
}
