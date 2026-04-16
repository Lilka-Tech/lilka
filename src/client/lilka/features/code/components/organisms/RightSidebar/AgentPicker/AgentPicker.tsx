import { useAgentPickerData } from '../../../../hooks/useAgentPickerData';

interface AgentPickerProps {
  selectedAgentId: string | null;
  onSelect: (agentId: string) => void;
}

export function AgentPicker({ selectedAgentId, onSelect }: AgentPickerProps) {
  const { agents } = useAgentPickerData();
  return (
    <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--outline-variant)' }}>
      <select
        value={selectedAgentId || ''}
        onChange={(e) => onSelect(e.target.value)}
        style={{
          width: '100%',
          padding: '6px 8px',
          background: 'var(--surface-container-highest)',
          color: 'var(--on-surface)',
          border: '1px solid var(--outline)',
          borderRadius: 'var(--radius-md)',
          fontSize: 'var(--text-xs)',
          fontFamily: 'var(--font-family-base)',
        }}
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
