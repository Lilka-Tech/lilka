import { Injectable } from '@nestjs/common';
import type { LspSession } from '../../domain/types/lsp.types';

@Injectable()
export class LspFormatter {
  toSessionResponse(session: LspSession) {
    return {
      sessionId: session.id,
      pid: session.pid,
      rootPath: session.rootUri,
      languageId: session.languageId,
      createdAt: session.createdAt,
    };
  }

  toSessionListResponse(sessions: LspSession[]) {
    return sessions.map((session) => this.toSessionResponse(session));
  }
}
