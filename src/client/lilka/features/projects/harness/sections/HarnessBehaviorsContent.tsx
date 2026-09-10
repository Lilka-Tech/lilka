import { useState } from 'react';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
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

export function HarnessBehaviorsContent() {
  const { projectId } = useActiveProject();
  const [selected, setSelected] = useState<(typeof BEHAVIORS)[number][0]>('context-compression');
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <InlineStatus compact>{uiText('projects.these.settings.belong.to.this.project.restoring.defaults.changes.7a7ace')}</InlineStatus>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {BEHAVIORS.map(([key, label]) => (
          <button key={key} type="button" className={`lk-btn lk-sm ${selected === key ? 'lk-primary' : 'lk-ghost'}`} onClick={() => setSelected(key)}>
            {label}
          </button>
        ))}
      </div>
      <SystemBehaviorDetailPanel behaviorKey={selected} fixedProjectId={projectId} />
    </div>
  );
}
