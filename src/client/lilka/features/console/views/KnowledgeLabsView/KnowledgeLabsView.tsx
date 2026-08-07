import type { CSSProperties } from 'react';
import { useCallback, useMemo, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import {
  consoleBodyStyle,
  consoleMainStyle,
  consoleSidebarItemDescStyle,
  consoleSidebarItemNameStyle,
  consoleSidebarItemStyle,
  consoleViewRootStyle,
} from '../../consoleViewLayout';
import { KnowledgeLabCreateDialog } from './KnowledgeLabCreateDialog';
import { KnowledgeLabDetail } from './KnowledgeLabDetail';

const sidebarStyle: CSSProperties = {
  width: 260,
  minWidth: 220,
  maxWidth: 320,
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  background: 'var(--lk-bg)',
};

const sidebarHeaderStyle: CSSProperties = {
  padding: '14px 14px 10px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  borderBottom: '1px solid var(--lk-border)',
};

const sidebarTitleStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
  textTransform: 'uppercase',
  letterSpacing: 0.5,
};

const sidebarListStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: 8,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const addBtnStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-panel)',
  padding: '4px 10px',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
};

const emptyStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: 'var(--lk-fg-3)',
  fontSize: 13,
  padding: 20,
  textAlign: 'center',
};

export function KnowledgeLabsView() {
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const labsQuery = trpc.knowledgeLabsRouter.queryLabs.useQuery();
  const createMutation = trpc.knowledgeLabsRouter.createLab.useMutation({
    onSuccess: (lab) => {
      labsQuery.refetch();
      setSelectedLabId(lab.id);
      setShowCreate(false);
    },
  });

  const labs = useMemo(() => labsQuery.data ?? [], [labsQuery.data]);

  const handleCreate = useCallback(
    (name: string, description: string) => {
      createMutation.mutate({ name, description: description || null });
    },
    [createMutation],
  );

  return (
    <div style={consoleViewRootStyle}>
      <div style={consoleBodyStyle}>
        {/* Sidebar: Lab list */}
        <div style={sidebarStyle}>
          <div style={sidebarHeaderStyle}>
            <span style={sidebarTitleStyle}>Knowledge Labs</span>
            <button type="button" style={addBtnStyle} onClick={() => setShowCreate(true)}>
              + New
            </button>
          </div>
          <div style={sidebarListStyle}>
            {labs.length === 0 && (
              <div style={{ padding: 16, fontSize: 12, color: 'var(--lk-fg-3)', textAlign: 'center' }}>No labs yet. Create one to get started.</div>
            )}
            {labs.map((lab) => (
              <button key={lab.id} type="button" style={consoleSidebarItemStyle(selectedLabId === lab.id)} onClick={() => setSelectedLabId(lab.id)}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={consoleSidebarItemNameStyle}>{lab.name}</div>
                  <div style={consoleSidebarItemDescStyle}>
                    {lab.sourceCount} sources · {lab.artifactCount} artifacts
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Main content */}
        <div style={consoleMainStyle}>
          {selectedLabId ? (
            <KnowledgeLabDetail
              labId={selectedLabId}
              onDelete={() => {
                setSelectedLabId(null);
                labsQuery.refetch();
              }}
            />
          ) : (
            <div style={emptyStyle}>Select a Knowledge Lab or create a new one to get started.</div>
          )}
        </div>
      </div>

      {showCreate && <KnowledgeLabCreateDialog onClose={() => setShowCreate(false)} onCreate={handleCreate} />}
    </div>
  );
}
