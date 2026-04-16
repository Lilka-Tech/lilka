import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { LspMessage, LspSession } from '../types/lsp.types';

interface ManagedSession {
  meta: LspSession;
  process: ChildProcessWithoutNullStreams;
  listeners: Array<(message: LspMessage) => void>;
  buffer: Buffer;
  requestId: number;
}

@Injectable()
export class LspManagerService implements OnApplicationShutdown {
  private sessions = new Map<string, ManagedSession>();

  async start(options: { rootPath: string; languageId?: string }): Promise<LspSession> {
    const id = randomUUID();
    const rootUri = pathToFileURL(options.rootPath).toString();
    const languageId = options.languageId ?? 'typescript';

    const proc = spawn('typescript-language-server', ['--stdio'], {
      env: { ...process.env, TSS_LOG: '' },
    });

    const managed: ManagedSession = {
      meta: { id, pid: proc.pid ?? 0, rootUri, languageId, createdAt: new Date() },
      process: proc,
      listeners: [],
      buffer: Buffer.alloc(0),
      requestId: 1,
    };

    proc.stdout.on('data', (chunk: Buffer) => {
      managed.buffer = Buffer.concat([managed.buffer, chunk]);
      this.processBuffer(managed);
    });

    this.sessions.set(id, managed);

    // Send LSP initialize request
    const initRequest = {
      jsonrpc: '2.0',
      id: managed.requestId++,
      method: 'initialize',
      params: {
        processId: process.pid,
        rootUri,
        capabilities: {
          textDocument: {
            hover: { contentFormat: ['markdown', 'plaintext'] },
            completion: { completionItem: { snippetSupport: true } },
            definition: {},
            references: {},
            documentSymbol: {},
            codeAction: {},
            formatting: {},
            rename: {},
            diagnostic: {},
          },
          workspace: {
            applyEdit: true,
            workspaceFolders: true,
          },
        },
        workspaceFolders: [
          { uri: rootUri, name: options.rootPath.split('/').pop() ?? 'workspace' },
        ],
      },
    };

    this.writeMessage(managed, initRequest);

    return managed.meta;
  }

  send(sessionId: string, message: unknown): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`LSP session ${sessionId} not found`);
    this.writeMessage(session, message);
  }

  onMessage(sessionId: string, callback: (message: LspMessage) => void): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`LSP session ${sessionId} not found`);
    session.listeners.push(callback);
  }

  get(sessionId: string): LspSession | undefined {
    return this.sessions.get(sessionId)?.meta;
  }

  list(): LspSession[] {
    return Array.from(this.sessions.values()).map((s) => s.meta);
  }

  destroy(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    // Clear listeners first
    session.listeners.length = 0;
    session.process.stdout.removeAllListeners('data');

    try {
      this.writeMessage(session, { jsonrpc: '2.0', method: 'shutdown', id: session.requestId++ });
      this.writeMessage(session, { jsonrpc: '2.0', method: 'exit' });
      session.process.kill();
    } catch {
      try { session.process.kill(); } catch { /* already dead */ }
    }
    this.sessions.delete(sessionId);
  }

  destroyAll(): void {
    for (const [id] of this.sessions) {
      this.destroy(id);
    }
  }

  async onApplicationShutdown() {
    this.destroyAll();
  }

  private writeMessage(session: ManagedSession, message: unknown): void {
    const body = JSON.stringify(message);
    const header = `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n`;
    session.process.stdin.write(header + body);
  }

  private processBuffer(session: ManagedSession): void {
    while (true) {
      const headerEnd = session.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break;

      const header = session.buffer.slice(0, headerEnd).toString('utf8');
      const match = header.match(/Content-Length:\s*(\d+)/i);
      if (!match) break;

      const contentLength = parseInt(match[1], 10);
      const bodyStart = headerEnd + 4;
      const bodyEnd = bodyStart + contentLength;

      if (session.buffer.length < bodyEnd) break;

      const body = session.buffer.slice(bodyStart, bodyEnd).toString('utf8');
      session.buffer = session.buffer.slice(bodyEnd);

      try {
        const payload = JSON.parse(body);
        const lspMessage: LspMessage = { sessionId: session.meta.id, payload };
        for (const listener of session.listeners) {
          listener(lspMessage);
        }
      } catch {
        // ignore malformed JSON
      }
    }
  }
}
