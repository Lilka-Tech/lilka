import { useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { TabItem } from '@/client/lilka/components/molecules/TabItem';
import { t as uiText } from '@/client/lilka/i18n';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { ExecutionContextTab } from './ExecutionContextTab';
import { RerunTab } from './RerunTab';
import { StepTimeline } from './StepTimeline';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

export interface StepInspectorPanelProps {
  step: StepResponse | null;
  onClose: () => void;
}

export function StepInspectorPanel({ step, onClose }: StepInspectorPanelProps) {
  const [activeTab, setActiveTab] = useState<'context' | 'rerun' | 'timeline'>('context');

  if (!step) return null;

  return (
    <Stack
      style={{ flex: 1, background: 'var(--lk-panel)', borderLeft: '1px solid var(--lk-border)', width: 400, minWidth: 400, overflow: 'hidden' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid var(--lk-border)' }}>
        <Text as="div" size={13} weight={700} tone="default" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {step.name}
        </Text>
        <button
          type="button"
          onClick={onClose}
          aria-label={uiText('components.close.7b2006')}
          style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--lk-fg-3)', padding: 4 }}
        >
          <Icon name="X" size="sm" />
        </button>
      </div>
      <div style={{ display: 'flex', borderBottom: '1px solid var(--lk-border)' }}>
        <TabItem label="Context" active={activeTab === 'context'} onClick={() => setActiveTab('context')} />
        <TabItem label="Rerun" active={activeTab === 'rerun'} onClick={() => setActiveTab('rerun')} />
        <TabItem label="Timeline" active={activeTab === 'timeline'} onClick={() => setActiveTab('timeline')} />
      </div>
      <Stack style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {activeTab === 'context' && <ExecutionContextTab step={step} />}
        {activeTab === 'rerun' && <RerunTab step={step} />}
        {activeTab === 'timeline' && <StepTimeline step={step} />}
      </Stack>
    </Stack>
  );
}
