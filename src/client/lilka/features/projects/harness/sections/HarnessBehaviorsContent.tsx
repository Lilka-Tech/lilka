import { useState } from 'react';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { SystemBehaviorDetailPanel } from '@/client/lilka/features/console/views/IntelligenceCatalogView/SystemBehaviorDetailPanel';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

const BEHAVIORS = [
  ['context-compression', 'Context Compression'],
  ['conversation-title', 'Geração de título'],
  ['memory-extraction', 'Memory Extraction'],
  ['self-improvement', 'Self Improvement'],
  ['streaming-status', 'Mensagens de atividade'],
] as const;

export function HarnessBehaviorsContent() {
  const { projectId } = useActiveProject();
  const [selected, setSelected] = useState<(typeof BEHAVIORS)[number][0]>('context-compression');
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <InlineStatus compact>
        Este projeto herda o padrão global até que um override explícito seja salvo aqui. Restaurar remove apenas o override do projeto.
      </InlineStatus>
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
