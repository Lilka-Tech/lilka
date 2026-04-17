import { useAgentPickerData } from '@client/lilka/features/code/hooks/useAgentPickerData';

interface AgentPickerProps {
  selectedAgentId: string | null;
  onSelect: (agentId: string) => void;
}

export function AgentPicker({ selectedAgentId, onSelect }: AgentPickerProps) {
  const { agents } = useAgentPickerData();
  return (
    <div className="border-b border-[color:var(--outline-variant)] px-3 py-2">
      <select
        value={selectedAgentId || ''}
        onChange={(e) => onSelect(e.target.value)}
        className="w-full rounded-[var(--radius-md)] border border-[color:var(--outline)] bg-[color:var(--surface-container-highest)] px-2 py-1.5 font-[var(--font-family-base)] text-xs text-[color:var(--on-surface)]"
      >
        <option value="">Select an agent...</option>
        {agents?.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {agent.name}
          </option>
        ))}
      </select>
    </div>
  );
}
