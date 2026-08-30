export type TerminalSession = {
  id: string;
  pid: number;
  cols: number;
  rows: number;
  cwd: string;
  createdAt: Date;
  projectId?: string | null;
};

export type TerminalOutput = {
  sessionId: string;
  data: string;
};

export type TerminalResize = {
  cols: number;
  rows: number;
};
