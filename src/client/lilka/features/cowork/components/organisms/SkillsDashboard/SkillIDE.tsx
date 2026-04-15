import type React from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { ToastRenderer } from '@/client/lilka/components/molecules/Toast';
import { SkillEditor } from './SkillEditor';
import { SkillEditorTabs } from './SkillEditorTabs';
import { SkillFileTree } from './SkillFileTree';
import { useSkillIDE } from './useSkillIDE';

interface SkillIDEProps {
  skillId: string;
}

export const SkillIDE: React.FC<SkillIDEProps> = ({ skillId }) => {
  const ide = useSkillIDE(skillId);

  // Find the active file's content from localContents (buffered) or from files array
  const activeFile = ide.files.find((f) => f.id === ide.activeTabId);
  const activeContent = ide.activeTabId
    ? (ide.localContents[ide.activeTabId] ?? activeFile?.content ?? '')
    : '';

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[200px_1fr] grid-rows-[auto_1fr] overflow-hidden rounded-[var(--radius-md)] border border-[var(--outline-variant)]">
      <div className="row-span-full overflow-y-auto border-r border-[var(--outline-variant)] bg-surface-container-low p-[var(--spacing-2)]">
        <SkillFileTree
          files={ide.files}
          activeFileId={ide.activeTabId}
          onFileSelect={ide.openFile}
          onCreateFile={ide.createFile}
          onDeleteFile={ide.deleteFile}
          onDeleteFolder={ide.deleteFolder}
        />
      </div>
      {ide.openTabs.length > 0 ? (
        <>
          <div className="border-b border-[var(--outline-variant)] bg-surface-container">
            <SkillEditorTabs
              tabs={ide.openTabs}
              activeTabId={ide.activeTabId}
              onTabSelect={ide.setActiveTabId}
              onTabClose={ide.closeTab}
            />
          </div>
          <div className="flex min-h-0 flex-col overflow-auto">
            {activeFile && (
              <SkillEditor
                content={activeContent}
                onChange={(content) => ide.updateContent(activeFile.id, content)}
                filePath={activeFile.path}
              />
            )}
          </div>
        </>
      ) : (
        <div className="col-start-2 row-span-full flex items-center justify-center text-[var(--on-surface-variant)]">
          <Typography variant="body" color="surface-variant">
            Selecione um arquivo para editar
          </Typography>
        </div>
      )}
      <ToastRenderer toast={ide.toast} hideToast={ide.hideToast} />
    </div>
  );
};
