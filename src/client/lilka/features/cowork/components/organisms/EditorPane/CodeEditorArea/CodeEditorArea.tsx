import { TabItem } from '@client/lilka/features/cowork/components/molecules/TabItem/TabItem';
import { useSelection } from '@client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import type React from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { trpc } from '@/client/lilka/service';
import './CodeEditorArea.css';

export interface CodeEditorAreaProps {
  codeString?: string;
}

export const CodeEditorArea: React.FC<CodeEditorAreaProps> = ({
  codeString = '// code goes here...',
}) => {
  const { selectedFilePath } = useSelection();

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
