import type React from 'react';

export type EditorPaneProps = Record<keyof any, never>;

export const EditorPane: React.FC<EditorPaneProps> = () => {
  return <div>EditorPane Component</div>;
};
