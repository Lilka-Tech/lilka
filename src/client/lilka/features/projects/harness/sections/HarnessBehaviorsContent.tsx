import { useState } from 'react';
import { SystemBehaviorDetailPanel } from '@/client/lilka/features/projects/harness/sections/SystemBehaviorDetailPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { COGNITIVE_RUNTIME_TOOL_BEHAVIOR_KEYS } from '@/server/shared/types/runtime-context-behavior';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

const CONTEXT_RUNTIME = [
  ['agent-controller', uiText('projects.runtimeContext.agentController')],
  ['memory-context', uiText('projects.runtimeContext.memoryContext')],
  ['knowledge-context', uiText('projects.runtimeContext.knowledgeContext')],
  ['context-filter', uiText('projects.runtimeContext.contextFilter')],
  ['tool-routing', uiText('projects.runtimeContext.toolRouting')],
  ['engine-denylist', uiText('projects.runtimeContext.engineDenylist')],
] as const;

const COGNITIVE_RUNTIME_TOOLS = COGNITIVE_RUNTIME_TOOL_BEHAVIOR_KEYS.map((key) => [key, uiText(`projects.runtimeContext.${key}`)] as const);

const INFRA_RUNTIME = [
  ['context-compression', uiText('components.context.compression.22aec2')],
  ['streaming-status', uiText('projects.activity.messages.41c9b8')],
] as const;

const AFTER_RUNTIME = [
  ['memory-extraction', uiText('projects.memory.extraction.running.label.a1c038')],
  ['conversation-title', uiText('projects.title.generation.e45d55')],
  ['self-improvement', 'Self Improvement'],
  ['chronicle', 'Chronicles'],
] as const;

type BehaviorKey =
  | (typeof CONTEXT_RUNTIME)[number][0]
  | (typeof COGNITIVE_RUNTIME_TOOLS)[number][0]
  | (typeof INFRA_RUNTIME)[number][0]
  | (typeof AFTER_RUNTIME)[number][0];

type HarnessBehaviorsContentProps = {
  headerActionsTarget?: HTMLElement | null;
};

function BehaviorChip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className={`lk-btn lk-sm ${active ? 'lk-primary' : 'lk-ghost'}`} onClick={onClick}>
      {label}
    </button>
  );
}

function BehaviorSection({ title, help, keys, selected, onSelect }: { title: string; help: string; keys: readonly (readonly [BehaviorKey, string])[]; selected: BehaviorKey; onSelect: (key: BehaviorKey) => void }) {
  return (
    <section style={{ display: 'grid', gap: 8 }}>
      <div>
        <strong style={{ fontSize: 13 }}>{title}</strong>
        <p style={{ margin: '4px 0 0', fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45, maxWidth: '65ch' }}>{help}</p>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {keys.map(([key, label]) => (
          <BehaviorChip key={key} active={selected === key} label={label} onClick={() => onSelect(key)} />
        ))}
      </div>
    </section>
  );
}

export function HarnessBehaviorsContent({ headerActionsTarget = null }: HarnessBehaviorsContentProps) {
  const { projectId } = useActiveProject();
  const [selected, setSelected] = useState<BehaviorKey>('agent-controller');
  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <BehaviorSection
        title={uiText('projects.behaviors.phase.during')}
        help={uiText('projects.behaviors.phase.duringHelp')}
        keys={CONTEXT_RUNTIME}
        selected={selected}
        onSelect={setSelected}
      />
      <BehaviorSection
        title={uiText('projects.behaviors.cognitiveTools.title')}
        help={uiText('projects.behaviors.cognitiveTools.help')}
        keys={COGNITIVE_RUNTIME_TOOLS}
        selected={selected}
        onSelect={setSelected}
      />
      <BehaviorSection
        title={uiText('projects.behaviors.infraRuntime.title')}
        help={uiText('projects.behaviors.infraRuntime.help')}
        keys={INFRA_RUNTIME}
        selected={selected}
        onSelect={setSelected}
      />
      <BehaviorSection
        title={uiText('projects.behaviors.phase.after')}
        help={uiText('projects.behaviors.phase.afterHelp')}
        keys={AFTER_RUNTIME}
        selected={selected}
        onSelect={setSelected}
      />
      <SystemBehaviorDetailPanel behaviorKey={selected} fixedProjectId={projectId} headerActionsTarget={headerActionsTarget} />
    </div>
  );
}
