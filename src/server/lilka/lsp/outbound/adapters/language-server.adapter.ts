import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { LanguageServerContract } from '../../domain/contracts/language-server.contract';
import type { LspMessage, LspSession } from '../../domain/types/lsp.types';

interface ManagedSession {
  meta: LspSession;
  process: ChildProcessWithoutNullStreams;
  listeners: Array<(message: LspMessage) => void>;
  buffer: Buffer;
  requestId: number;
  destroyed: boolean;
  waiters: Array<() => void>;
}

@Injectable()
export class LanguageServerAdapter extends LanguageServerContract implements OnApplicationShutdown {
  private sessions = new Map<string, ManagedSession>();

  async start(options: { rootPath: string; languageId?: string }): Promise<LspSession> {
    const id = randomUUID();
    const rootUri = pathToFileURL(options.rootPath).toString();
    const languageId = options.languageId ?? 'typescript';

    const proc = spawn('typescript-language-server', ['--stdio'], {
      // biome-ignore lint/style/useNamingConvention: external env var name required by typescript-language-server
      env: { ...process.env, TSS_LOG: '' },
    });

    const managed: ManagedSession = {
      meta: { id, pid: proc.pid ?? 0, rootUri, languageId, createdAt: new Date() },
      process: proc,
      listeners: [],
      buffer: Buffer.alloc(0),
      requestId: 1,
      destroyed: false,
      waiters: [],
    };

    proc.stdout.on('data', (chunk: Buffer) => {
      managed.buffer = Buffer.concat([managed.buffer, chunk]);
      this.processBuffer(managed);
    });

    this.sessions.set(id, managed);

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
        workspaceFolders: [{ uri: rootUri, name: options.rootPath.split('/').pop() ?? 'workspace' }],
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

  async *subscribe(sessionId: string): AsyncGenerator<LspMessage, void, unknown> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`LSP session ${sessionId} not found`);

    const buffer: LspMessage[] = [];
    const listener = (message: LspMessage) => {
      buffer.push(message);
      const waiter = session.waiters.shift();
      waiter?.();
    };
    session.listeners.push(listener);

    try {
      while (!session.destroyed) {
        while (buffer.length > 0) {
          const next = buffer.shift();
          if (next) yield next;
        }
        if (session.destroyed) break;
        await new Promise<void>((resolve) => {
          // Register the waiter BEFORE rechecking the buffer to close the race:
          // if a listener fires between the buffer check and push, it will find
          // this waiter and wake us. If the buffer already has items (pushed
          // before we registered), resolve synchronously so we loop and drain.
          session.waiters.push(resolve);
          if (buffer.length > 0 || session.destroyed) {
            const idx = session.waiters.indexOf(resolve);
            if (idx !== -1) session.waiters.splice(idx, 1);
            resolve();
          }
        });
      }
    } finally {
      const idx = session.listeners.indexOf(listener);
      if (idx !== -1) session.listeners.splice(idx, 1);
    }
  }

  list(): LspSession[] {
    return Array.from(this.sessions.values()).map((s) => s.meta);
  }

  destroy(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    session.destroyed = true;
    session.listeners.length = 0;
    session.process.stdout.removeAllListeners('data');

    const waiters = session.waiters.splice(0);
    for (const resolve of waiters) resolve();

    try {
      this.writeMessage(session, { jsonrpc: '2.0', method: 'shutdown', id: session.requestId++ });
      this.writeMessage(session, { jsonrpc: '2.0', method: 'exit' });
      session.process.kill();
    } catch {
      try {
        session.process.kill();
      } catch {
        /* already dead */
      }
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
