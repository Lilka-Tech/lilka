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
    <div className="agent-tab-content agent-definition-tab">
      <div className="definition-info-banner">
        <Icon name="help-circle" size={14} />
        <span>
          A definicao e o system prompt do agente. Descreva quem ele e, como deve se comportar, qual
          o tom das respostas, quais tarefas executar e limites a respeitar.
        </span>
      </div>
      <textarea
        className="agent-system-prompt-editor"
        value={systemPromptDraft}
        onChange={(e) => onSystemPromptChange(e.target.value)}
        placeholder="Descreva a identidade, o papel e as responsabilidades deste agente. Por exemplo: quem ele é, como deve se comportar, qual o tom das respostas, quais tarefas ele deve executar e quais limites deve respeitar."
      />
    </div>
  );
};
