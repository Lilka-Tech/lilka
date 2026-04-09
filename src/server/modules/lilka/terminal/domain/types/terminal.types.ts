export interface TerminalSession {
  id: string;
  pid: number;
  cols: number;
  rows: number;
  cwd: string;
  createdAt: Date;
}

export interface TerminalOutput {
  sessionId: string;
  data: string;
}

export interface TerminalResize {
  cols: number;
  rows: number;
}
