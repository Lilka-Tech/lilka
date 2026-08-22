import type { CSSProperties } from 'react';
import { useState } from 'react';
import { trpc } from '@/client/lilka/service';
import {
  consoleMetricPillStyle,
  consoleMetricRowStyle,
  consolePanelContentStyle,
  consolePanelStyle,
  consoleSectionBodyStyle,
  consoleSectionCardStyle,
  consoleSectionDescStyle,
  consoleSectionHeaderStyle,
  consoleSectionTitleStyle,
} from '../../consoleViewLayout';

interface KnowledgeLabDetailProps {
  labId: string;
  onDelete: () => void;
}

const tabBarStyle: CSSProperties = {
  display: 'flex',
  gap: 0,
  borderBottom: '1px solid var(--lk-border)',
  padding: '0 16px',
  background: 'var(--lk-bg)',
};

const tabStyle = (active: boolean): CSSProperties => ({
  padding: '10px 16px',
  fontSize: 12,
  fontWeight: 600,
  color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
  background: 'transparent',
  border: 'none',
  borderBottom: active ? '2px solid var(--lk-accent)' : '2px solid transparent',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
});

const headerStyle: CSSProperties = {
  padding: '16px 20px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
};

const headerTitleStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 700,
  color: 'var(--lk-fg)',
};

const deleteBtnStyle: CSSProperties = {
  border: '1px solid var(--lk-border-danger, var(--lk-border))',
  borderRadius: 6,
  background: 'transparent',
  padding: '5px 12px',
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-danger, #e55)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
};

const itemRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '10px 0',
  borderBottom: '1px solid var(--lk-border)',
  gap: 12,
};

const itemNameStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--lk-fg)',
};

const itemMetaStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

const badgeStyle = (status: string): CSSProperties => ({
  padding: '2px 8px',
  borderRadius: 4,
  fontSize: 10.5,
  fontWeight: 600,
  textTransform: 'uppercase',
  background: status === 'indexed' ? 'var(--lk-bg-success, #e8f5e9)' : status === 'failed' ? 'var(--lk-bg-danger, #fbe9e7)' : 'var(--lk-bg-2)',
  color: status === 'indexed' ? 'var(--lk-fg-success, #2e7d32)' : status === 'failed' ? 'var(--lk-fg-danger, #c62828)' : 'var(--lk-fg-3)',
});

type Tab = 'sources' | 'notes' | 'artifacts' | 'search';

export function KnowledgeLabDetail({ labId, onDelete }: KnowledgeLabDetailProps) {
  const [tab, setTab] = useState<Tab>('sources');
  const [searchQuery, setSearchQuery] = useState('');

  // biome-ignore lint/suspicious/noExplicitAny: tRPC UUID type coercion
  const labQuery = trpc.knowledgeLabsRouter.queryLabById.useQuery({ id: labId as any });
  const deleteMutation = trpc.knowledgeLabsRouter.deleteLab.useMutation({ onSuccess: onDelete });
  // biome-ignore lint/suspicious/noExplicitAny: tRPC UUID type coercion
  const notesQuery = trpc.knowledgeLabsRouter.queryNotes.useQuery({ labId: labId as any });
  const searchMutation = trpc.knowledgeLabsRouter.searchKnowledge.useQuery(
    // biome-ignore lint/suspicious/noExplicitAny: tRPC UUID type coercion
    { labId: labId as any, query: searchQuery },
    { enabled: tab === 'search' && searchQuery.length > 1 },
  );
  const processMutation = trpc.knowledgeLabsRouter.processSource.useMutation({
    onSuccess: () => labQuery.refetch(),
  });

  const lab = labQuery.data;

  if (!lab) {
    return <div style={{ padding: 20, color: 'var(--lk-fg-3)', fontSize: 13 }}>{labQuery.isLoading ? 'Loading...' : 'Lab not found'}</div>;
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Header */}
      <div style={headerStyle}>
        <div>
          <div style={headerTitleStyle}>{lab.name}</div>
          {lab.description && <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 2 }}>{lab.description}</div>}
        </div>
        {/* biome-ignore lint/suspicious/noExplicitAny: tRPC UUID type coercion */}
        <button type="button" style={deleteBtnStyle} onClick={() => deleteMutation.mutate({ id: labId as any })}>
          Delete Lab
        </button>
      </div>

      {/* Metrics */}
      <div style={{ padding: '10px 20px', borderBottom: '1px solid var(--lk-border)' }}>
        <div style={consoleMetricRowStyle}>
          <span style={consoleMetricPillStyle}>{lab.sourceCount} sources</span>
          <span style={consoleMetricPillStyle}>{lab.artifactCount} artifacts</span>
          <span style={consoleMetricPillStyle}>{lab.tags.length} tags</span>
          <span style={consoleMetricPillStyle}>{lab.status}</span>
        </div>
      </div>

      {/* Tab bar */}
      <div style={tabBarStyle}>
        <button type="button" style={tabStyle(tab === 'sources')} onClick={() => setTab('sources')}>
          Sources
        </button>
        <button type="button" style={tabStyle(tab === 'notes')} onClick={() => setTab('notes')}>
          Notes
        </button>
        <button type="button" style={tabStyle(tab === 'artifacts')} onClick={() => setTab('artifacts')}>
          Artifacts
        </button>
        <button type="button" style={tabStyle(tab === 'search')} onClick={() => setTab('search')}>
          Search
        </button>
      </div>

      {/* Tab content */}
      <div style={consolePanelStyle}>
        <div style={consolePanelContentStyle}>
          {tab === 'sources' && (
            <div style={consoleSectionCardStyle}>
              <div style={consoleSectionHeaderStyle}>
                <h3 style={consoleSectionTitleStyle}>Sources</h3>
                <p style={consoleSectionDescStyle}>Content sources indexed in this Knowledge Lab.</p>
              </div>
              <div style={consoleSectionBodyStyle}>
                {lab.sources.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>No sources yet. Add sources via agent tools or the API.</div>
                ) : (
                  lab.sources.map((source) => (
                    <div key={source.id} style={itemRowStyle}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={itemNameStyle}>{source.name}</div>
                        <div style={itemMetaStyle}>
                          {source.sourceType} · {source.chunkCount} chunks
                          {source.uri && ` · ${source.uri}`}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <span style={badgeStyle(source.status)}>{source.status}</span>
                        {(source.status === 'pending' || source.status === 'stale') && (
                          <button
                            type="button"
                            style={{
                              ...deleteBtnStyle,
                              color: 'var(--lk-accent)',
                              borderColor: 'var(--lk-accent)',
                            }}
                            onClick={() => processMutation.mutate({ id: source.id as unknown as string })}
                          >
                            Process
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'notes' && (
            <div style={consoleSectionCardStyle}>
              <div style={consoleSectionHeaderStyle}>
                <h3 style={consoleSectionTitleStyle}>Notes</h3>
                <p style={consoleSectionDescStyle}>Knowledge proposed by agents or created manually.</p>
              </div>
              <div style={consoleSectionBodyStyle}>
                {(notesQuery.data ?? []).length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>No notes yet. Agents can propose notes using the propose_knowledge_note tool.</div>
                ) : (
                  (notesQuery.data ?? []).map((note) => (
                    <div key={note.id} style={itemRowStyle}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={itemNameStyle}>{note.title}</div>
                        <div style={itemMetaStyle}>
                          {note.proposedBy ?? 'user'} · {note.tags.join(', ') || 'no tags'}
                        </div>
                      </div>
                      <span style={badgeStyle(note.status === 'accepted' ? 'indexed' : note.status === 'rejected' ? 'failed' : 'pending')}>{note.status}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'artifacts' && (
            <div style={consoleSectionCardStyle}>
              <div style={consoleSectionHeaderStyle}>
                <h3 style={consoleSectionTitleStyle}>Artifacts</h3>
                <p style={consoleSectionDescStyle}>Generated documents, reports, summaries, and deliverables.</p>
              </div>
              <div style={consoleSectionBodyStyle}>
                {lab.artifacts.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
                    No artifacts yet. Agents can generate artifacts using the generate_knowledge_artifact tool.
                  </div>
                ) : (
                  lab.artifacts.map((artifact) => (
                    <div key={artifact.id} style={itemRowStyle}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={itemNameStyle}>{artifact.title}</div>
                        <div style={itemMetaStyle}>
                          {artifact.artifactType} · {artifact.citations.length} citations · {artifact.createdBy ?? 'unknown'}
                        </div>
                      </div>
                      <span style={badgeStyle(artifact.status === 'published' ? 'indexed' : 'pending')}>{artifact.status}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'search' && (
            <div style={consoleSectionCardStyle}>
              <div style={consoleSectionHeaderStyle}>
                <h3 style={consoleSectionTitleStyle}>Search Knowledge</h3>
                <p style={consoleSectionDescStyle}>Search across indexed content in this lab.</p>
              </div>
              <div style={consoleSectionBodyStyle}>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search knowledge..."
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    border: '1px solid var(--lk-border)',
                    borderRadius: 8,
                    background: 'var(--lk-bg)',
                    color: 'var(--lk-fg)',
                    fontSize: 13,
                    fontFamily: 'var(--lk-ff)',
                    outline: 'none',
                  }}
                />
                {searchMutation.data && searchMutation.data.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                    {searchMutation.data.map((chunk) => (
                      <div
                        key={chunk.id}
                        style={{
                          padding: '12px 14px',
                          border: '1px solid var(--lk-border)',
                          borderRadius: 8,
                          background: 'var(--lk-bg)',
                          fontSize: 12.5,
                          lineHeight: 1.5,
                        }}
                      >
                        {chunk.heading && <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)', marginBottom: 4 }}>{chunk.heading}</div>}
                        <div style={{ color: 'var(--lk-fg)', whiteSpace: 'pre-wrap' }}>{chunk.content.slice(0, 400)}</div>
                        <div style={{ marginTop: 6, fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                          {chunk.chunkType} · position {chunk.position}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {searchMutation.data?.length === 0 && searchQuery.length > 1 && (
                  <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', padding: 8 }}>No results found.</div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
