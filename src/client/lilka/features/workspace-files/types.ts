export interface WorkspaceFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

export type WorkspaceFileActionSettledHandler = () => void | Promise<void>;
