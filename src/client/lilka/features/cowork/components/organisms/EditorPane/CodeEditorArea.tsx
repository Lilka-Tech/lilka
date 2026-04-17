import type React from 'react';
import { TabItem } from '@/client/lilka/components/molecules/TabItem';
import { Typography } from '@/client/lilka/components/ui/typography';
import { useFileContentData } from '@client/lilka/features/cowork/hooks/useFileContentData';
import { useSelection } from '../../pages/Workspace/WorkspaceContext';

export interface CodeEditorAreaProps {
  codeString?: string;
}

export const CodeEditorArea: React.FC<CodeEditorAreaProps> = ({ codeString = '// code goes here...' }) => {
  const { selectedFilePath } = useSelection();

  const { content: fileContent, isLoading } = useFileContentData(selectedFilePath ?? undefined);

  const fileName = selectedFilePath?.split('/').pop() || 'main.ts';
  const displayContent = fileContent ?? codeString;

  return (
    <div className="flex h-full flex-1 flex-col overflow-hidden rounded-[var(--radius-md)] bg-surface-container">
      <div className="flex bg-surface-container-lowest px-[var(--spacing-4)]">
        <TabItem label={fileName} active />
      </div>
      <div className="flex-1 overflow-auto p-[var(--spacing-6)] text-[var(--on-surface)]">
        {isLoading ? (
          <Typography variant="code" className="whitespace-pre-wrap leading-relaxed">
            Carregando...
          </Typography>
        ) : (
          <Typography variant="code" className="whitespace-pre-wrap leading-relaxed">
            {displayContent}
          </Typography>
        )}
      </div>
    </div>
  );
};
