import type React from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';

interface AgentDefinitionTabProps {
  systemPromptDraft: string;
  onSystemPromptChange: (value: string) => void;
}

export const AgentDefinitionTab: React.FC<AgentDefinitionTabProps> = ({
  systemPromptDraft,
  onSystemPromptChange,
}) => {
  return (
    <div className="flex flex-1 flex-col min-h-0 p-[var(--spacing-4)]">
      <div className="mb-[var(--spacing-3)] flex items-start gap-[var(--spacing-2)] rounded-md border border-[var(--outline-variant)] bg-[hsl(var(--surface-container-low))] p-[var(--spacing-3)] text-xs leading-[1.5] text-[var(--on-surface-variant)] [&_svg]:mt-px [&_svg]:shrink-0 [&_svg]:opacity-60">
        <Icon name="help-circle" size={14} />
        <span>
          A definicao e o system prompt do agente. Descreva quem ele e, como deve se comportar, qual
          o tom das respostas, quais tarefas executar e limites a respeitar.
        </span>
      </div>
      <textarea
        className="w-full flex-1 resize-none rounded-md border border-[var(--outline-variant)] bg-[hsl(var(--surface-container))] p-[var(--spacing-3)] font-mono text-sm leading-[1.6] text-[var(--on-surface)] break-words outline-none transition-colors focus:border-accent placeholder:text-[var(--on-surface-variant)] placeholder:opacity-60"
        value={systemPromptDraft}
        onChange={(e) => onSystemPromptChange(e.target.value)}
        placeholder="Descreva a identidade, o papel e as responsabilidades deste agente. Por exemplo: quem ele é, como deve se comportar, qual o tom das respostas, quais tarefas ele deve executar e quais limites deve respeitar."
      />
    </div>
  );
};
