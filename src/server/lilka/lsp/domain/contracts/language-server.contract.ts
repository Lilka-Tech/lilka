import type { LspMessage, LspSession } from '../types/lsp.types';

export abstract class LanguageServerContract {
  abstract start(options: { rootPath: string; languageId?: string }): Promise<LspSession>;

  abstract send(sessionId: string, message: unknown): void;

  abstract subscribe(sessionId: string): AsyncGenerator<LspMessage, void, unknown>;

  abstract destroy(sessionId: string): void;

  abstract list(): LspSession[];
}
