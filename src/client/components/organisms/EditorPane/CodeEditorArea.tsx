import type React from 'react';
import { trpc } from '../../../service';
import { Typography } from '../../atoms/Typography/Typography';
import { TabItem } from '../../molecules/TabItem/TabItem';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './CodeEditorArea.css';

export interface CodeEditorAreaProps {
  codeString?: string;
}

export const CodeEditorArea: React.FC<CodeEditorAreaProps> = ({
  codeString = '// code goes here...',
}) => {
  const { selectedFilePath } = useWorkspace();

  const { data: fileContent, isLoading } = trpc.filesystemRouter.readFile.useQuery(
    selectedFilePath || '',
    { enabled: !!selectedFilePath },
  );

  const fileName = selectedFilePath?.split('/').pop() || 'main.ts';
  const displayContent = fileContent ?? codeString;

  return (
    <div className="lilka-editor-area">
      <div className="editor-tabs">
        <TabItem label={fileName} active />
      </div>
      <div className="editor-content">
        {isLoading ? (
          <Typography variant="code" className="code-text">
            Carregando...
          </Typography>
        ) : (
          <Typography variant="code" className="code-text">
            {displayContent}
          </Typography>
        )}
      </div>
    </div>
  );
};
