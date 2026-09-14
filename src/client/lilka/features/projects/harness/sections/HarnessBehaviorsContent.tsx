import { useState } from 'react';
import { SystemBehaviorDetailPanel } from '@/client/lilka/features/projects/harness/sections/SystemBehaviorDetailPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

const BEHAVIORS = [
  ['context-compression', 'Context Compression'],
  ['streaming-status', uiText('projects.activity.messages.41c9b8')],
  ['conversation-title', uiText('projects.title.generation.e45d55')],
  ['memory-extraction', 'Memory Extraction'],
  ['self-improvement', 'Self Improvement'],
  ['chronicle', 'Chronicles'],
] as const;

type HarnessBehaviorsContentProps = {
  headerActionsTarget?: HTMLElement | null;
};

export function HarnessBehaviorsContent({ headerActionsTarget = null }: HarnessBehaviorsContentProps) {
  const { projectId } = useActiveProject();
  const [selected, setSelected] = useState<(typeof BEHAVIORS)[number][0]>('context-compression');
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {BEHAVIORS.map(([key, label]) => (
          <button key={key} type="button" className={`lk-btn lk-sm ${selected === key ? 'lk-primary' : 'lk-ghost'}`} onClick={() => setSelected(key)}>
            {label}
          </button>
        ))}
      </div>
      <SystemBehaviorDetailPanel behaviorKey={selected} fixedProjectId={projectId} headerActionsTarget={headerActionsTarget} />
    </div>
  );
}
