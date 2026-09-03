import { useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { OwnershipChip } from '@/client/lilka/features/console/components/OwnershipChip';
import { SystemBehaviorDetailPanel } from './SystemBehaviorDetailPanel';

const BEHAVIORS = [
  ['context-compression', 'Context Compression'],
  ['conversation-title', 'Geração de título'],
  ['memory-extraction', 'Memory Extraction'],
  ['self-improvement', 'Self Improvement'],
  ['streaming-status', 'Mensagens de atividade'],
] as const;

export function GlobalBehaviorsView() {
  const [selected, setSelected] = useState<(typeof BEHAVIORS)[number][0]>('context-compression');
  return (
    <ContentShell
      breadcrumbs={['Console', 'Inteligência', 'Comportamentos']}
      title="Comportamentos globais"
      description="Defaults do runtime. Overrides de projeto são configurados somente no Harness."
      icon="Bolt"
      headerActions={<OwnershipChip owner="runtime" />}
    >
      <div style={{ display: 'grid', gap: 16 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {BEHAVIORS.map(([key, label]) => (
            <button key={key} type="button" className={`lk-btn lk-sm ${selected === key ? 'lk-primary' : 'lk-ghost'}`} onClick={() => setSelected(key)}>
              {label}
            </button>
          ))}
        </div>
        <SystemBehaviorDetailPanel behaviorKey={selected} fixedProjectId={null} />
      </div>
    </ContentShell>
  );
}
