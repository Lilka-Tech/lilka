import { useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { TabItem } from '@/client/lilka/components/molecules/TabItem';
import { t as uiText } from '@/client/lilka/i18n';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { ExecutionContextTab } from './ExecutionContextTab';
import { RerunTab } from './RerunTab';
import { StepTimeline } from './StepTimeline';

export interface StepInspectorPanelProps {
  step: StepResponse | null;
  onClose: () => void;
}

export function StepInspectorPanel({ step, onClose }: StepInspectorPanelProps) {
  const [activeTab, setActiveTab] = useState<'context' | 'rerun' | 'timeline'>('context');

  if (!step) return null;

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--lk-panel)',
        borderLeft: '1px solid var(--lk-border)',
        width: 400,
        minWidth: 400,
        overflow: 'hidden',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid var(--lk-border)' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {step.name}
        </div>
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
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {activeTab === 'context' && <ExecutionContextTab step={step} />}
        {activeTab === 'rerun' && <RerunTab step={step} />}
        {activeTab === 'timeline' && <StepTimeline step={step} />}
      </div>
    </div>
  );
}
