export interface LspSession {
  id: string;
  pid: number;
  rootUri: string;
  languageId: string;
  createdAt: Date;
}

export interface LspMessage {
  sessionId: string;
  payload: unknown;
}
