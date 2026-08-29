export type TerminalSession = {
  id: string;
  pid: number;
  cols: number;
  rows: number;
  cwd: string;
  createdAt: Date;
  projectId?: string | null;
  tigRootId?: string | null;
  scopeId?: string | null;
  workspacePath?: string | null;
  integrationStatus?: 'active' | 'integrated' | 'conflicted' | 'failed';
};

export type TerminalOutput = {
  sessionId: string;
  data: string;
};

export type TerminalResize = {
  cols: number;
  rows: number;
};
