import type React from 'react';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { ToastRenderer } from '@/client/lilka/components/molecules/Toast';
import { SkillEditor } from '../SkillEditor';
import { SkillEditorTabs } from '../SkillEditorTabs';
import { SkillFileTree } from '../SkillFileTree';
import { useSkillIDE } from './useSkillIDE';
import './SkillIDE.css';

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
    <div className="skill-ide">
      <div className="skill-ide__tree">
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
          <div className="skill-ide__tabs">
            <SkillEditorTabs
              tabs={ide.openTabs}
              activeTabId={ide.activeTabId}
              onTabSelect={ide.setActiveTabId}
              onTabClose={ide.closeTab}
            />
          </div>
          <div className="skill-ide__editor">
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
        <div className="skill-ide__empty">
          <Typography variant="body" color="surface-variant">
            Selecione um arquivo para editar
          </Typography>
        </div>
      )}
      <ToastRenderer toast={ide.toast} hideToast={ide.hideToast} />
    </div>
  );
};
