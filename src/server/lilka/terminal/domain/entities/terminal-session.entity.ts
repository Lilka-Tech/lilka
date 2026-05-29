export type TerminalSession = {
  id: string;
  pid: number;
  cols: number;
  rows: number;
  cwd: string;
  createdAt: Date;
};

export type TerminalOutput = {
  sessionId: string;
  data: string;
};

export type TerminalResize = {
  cols: number;
  rows: number;
};
