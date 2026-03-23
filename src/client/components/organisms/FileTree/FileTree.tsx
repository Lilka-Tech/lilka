import type React from 'react';

export type FileTreeProps = Record<keyof any, never>;

export const FileTree: React.FC<FileTreeProps> = () => {
  return <div>FileTree Component</div>;
};
