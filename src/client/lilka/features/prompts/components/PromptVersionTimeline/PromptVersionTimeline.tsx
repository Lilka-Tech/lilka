export interface PromptVersion {
  id: string;
  version: number;
  isActive: boolean;
  createdAt: string;
}

interface PromptVersionTimelineProps {
  versions: PromptVersion[];
  selectedVersionId: string | null;
  onSelectVersion: (id: string) => void;
  onActivateVersion: (id: string) => void;
}

export function PromptVersionTimeline({ versions, selectedVersionId, onSelectVersion, onActivateVersion }: PromptVersionTimelineProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px', minWidth: '250px', borderLeft: '1px solid var(--border)' }}>
      <div style={{ fontWeight: 'bold' }}>Version History</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', overflow: 'auto' }}>
        {versions.map((version) => (
          <div
            key={version.id}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              padding: '12px',
              border: `1px solid ${selectedVersionId === version.id ? 'var(--accent)' : 'var(--border)'}`,
              borderRadius: '8px',
              cursor: 'pointer',
              backgroundColor: selectedVersionId === version.id ? 'var(--accent-subtle, rgba(0,0,0,0.1))' : 'var(--bg2)',
            }}
            onClick={() => onSelectVersion(version.id)}
          >
            <div style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 'bold' }}>v{version.version}</span>
              {version.isActive && (
                <span style={{ background: 'var(--ok, green)', color: 'white', padding: '2px 6px', borderRadius: '4px', fontSize: '12px' }}>Active</span>
              )}
            </div>
            <span style={{ fontSize: '12px', color: 'var(--fg3, gray)' }}>{new Date(version.createdAt).toLocaleString()}</span>
            {!version.isActive && selectedVersionId === version.id && (
              <button
                onClick={(e: any) => {
                  e.stopPropagation();
                  onActivateVersion(version.id);
                }}
                style={{
                  marginTop: '8px',
                  cursor: 'pointer',
                  color: 'var(--accent)',
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  textAlign: 'left',
                  fontWeight: 'bold',
                }}
              >
                Set as Active
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
