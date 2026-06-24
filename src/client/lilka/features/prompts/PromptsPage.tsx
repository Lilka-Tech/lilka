import React, { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button/Button';
import { PromptDiffView } from './components/PromptDiffView/PromptDiffView';
import { PromptEditor } from './components/PromptEditor/PromptEditor';
import { type PromptVersion, PromptVersionTimeline } from './components/PromptVersionTimeline/PromptVersionTimeline';
import { usePrompts, usePromptVersions } from './hooks/usePrompts';

export function PromptsPage() {
  const projectId = 'TODO_PROJECT_ID'; // In a real app we'd get this from context, but I removed SelectedProjectContext
  const { prompts, create, remove, isLoading } = usePrompts(projectId);
  const [selectedPromptId, setSelectedPromptId] = useState<string | null>(null);

  const selectedPrompt = prompts.find((p) => p.id === selectedPromptId);

  return (
    <div style={{ display: 'flex', flexDirection: 'row', flex: 1, overflow: 'hidden', height: '100%', width: '100%' }}>
      {/* Sidebar: List of Prompts */}
      <div style={{ display: 'flex', flexDirection: 'column', width: 300, borderRight: '1px solid var(--border)', background: 'var(--bg2)' }}>
        <div style={{ padding: 16, display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: '18px' }}>Prompts</h3>
          <Button
            onClick={() => {
              if (projectId) {
                create.mutate({ name: 'New Prompt', projectId, content: 'You are a helpful assistant.' });
              }
            }}
            size="sm"
          >
            New
          </Button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'auto' }}>
          {isLoading ? (
            <div style={{ padding: 16 }}>Loading...</div>
          ) : (
            prompts.map((prompt) => (
              <div
                key={prompt.id}
                style={{
                  padding: 16,
                  cursor: 'pointer',
                  borderBottom: '1px solid var(--border)',
                  background: selectedPromptId === prompt.id ? 'var(--bg3, rgba(0,0,0,0.05))' : 'transparent',
                }}
                onClick={() => setSelectedPromptId(prompt.id)}
              >
                <div style={{ fontWeight: 'bold' }}>{prompt.name}</div>
                <div style={{ fontSize: '12px', color: 'var(--fg3, gray)' }}>{prompt.description || 'No description'}</div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Main Content */}
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
        {selectedPrompt ? (
          <PromptDetail prompt={selectedPrompt} />
        ) : (
          <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', color: 'var(--fg3, gray)' }}>Select a prompt to edit</div>
        )}
      </div>
    </div>
  );
}

function PromptDetail({ prompt }: { prompt: any }) {
  const { versions } = usePromptVersions(prompt.id);
  const { update, remove, createVersion, activateVersion } = usePrompts(prompt.projectId);

  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [draftContent, setDraftContent] = useState<string>('');
  const [diffMode, setDiffMode] = useState<boolean>(false);

  // Set selected version to active version on load
  React.useEffect(() => {
    if (versions.length > 0 && !selectedVersionId) {
      const active = versions.find((v: any) => v.isActive) || versions[0];
      setSelectedVersionId(active.id);
      setDraftContent(active.content);
    }
  }, [versions, selectedVersionId]);

  const selectedVersion = versions.find((v: any) => v.id === selectedVersionId);
  const activeVersion = versions.find((v: any) => v.isActive);

  const handleSave = () => {
    createVersion.mutate({ promptId: prompt.id, content: draftContent, isActive: true });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'row', flex: 1, overflow: 'hidden' }}>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
        {/* Header */}
        <div
          style={{
            padding: 16,
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <h3 style={{ margin: 0, fontSize: '18px' }}>{prompt.name}</h3>
            <span style={{ fontSize: '14px', color: 'var(--fg3, gray)' }}>{prompt.description || 'No description'}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
            <Button variant="ghost" onClick={() => setDiffMode(!diffMode)}>
              {diffMode ? 'Edit Mode' : 'Diff vs Active'}
            </Button>
            <Button onClick={handleSave} disabled={draftContent === selectedVersion?.content}>
              Save New Version
            </Button>
          </div>
        </div>

        {/* Editor or Diff */}
        <div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
          {diffMode && activeVersion ? (
            <PromptDiffView originalContent={activeVersion.content} modifiedContent={draftContent} />
          ) : (
            <PromptEditor content={draftContent} onChange={setDraftContent} />
          )}
        </div>
      </div>

      {/* Timeline */}
      <PromptVersionTimeline
        versions={versions}
        selectedVersionId={selectedVersionId}
        onSelectVersion={(id) => {
          setSelectedVersionId(id);
          const ver = versions.find((v: any) => v.id === id);
          if (ver) setDraftContent(ver.content);
        }}
        onActivateVersion={(id) => activateVersion.mutate({ id })}
      />
    </div>
  );
}
