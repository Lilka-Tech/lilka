import type React from 'react';
import { Typography } from '../../atoms/Typography/Typography';
import { TabItem } from '../../molecules/TabItem/TabItem';
import './CodeEditorArea.css';

export interface CodeEditorAreaProps {
  codeString?: string;
}

export const CodeEditorArea: React.FC<CodeEditorAreaProps> = ({
  codeString = '// code goes here...',
}) => {
  return (
    <div className="lilka-editor-area">
      <div className="editor-tabs">
        <TabItem label="main.ts" active />
        <TabItem label="app.module.ts" />
        <TabItem label="package.json" />
      </div>
      <div className="editor-content">
        <Typography variant="code" className="code-text">
          {codeString}
        </Typography>
      </div>
    </div>
  );
};
