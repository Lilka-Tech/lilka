import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { BadRequestException, Injectable } from '@nestjs/common';
import { LspContract } from '../../domain/contracts/lsp.contract';
import { LspEntity } from '../../domain/entities/lsp.entity';
import { JavascriptLspStrategyAdapter } from './strategies/javascript-lsp.strategy';
import { PythonLspStrategyAdapter } from './strategies/python-lsp.strategy';
import { RustLspStrategyAdapter } from './strategies/rust-lsp.strategy';
import { TypescriptLspStrategyAdapter } from './strategies/typescript-lsp.strategy';

class ManagedLspProcess {
  buffer = Buffer.alloc(0);
  requestId = 1;
  messages: LspEntity[] = [];
  notify?: () => void;
  destroyed = false;
  error?: Error;

  constructor(readonly process: ReturnType<typeof spawn>) {}
}

@Injectable()
export class LspAdapter extends LspContract {
  private readonly strategies: LspContract[];

  constructor(
    typescriptStrategy: TypescriptLspStrategyAdapter,
    javascriptStrategy: JavascriptLspStrategyAdapter,
    pythonStrategy: PythonLspStrategyAdapter,
    rustStrategy: RustLspStrategyAdapter,
  ) {
    super();
    this.strategies = [typescriptStrategy, javascriptStrategy, pythonStrategy, rustStrategy];
  }

  async *subscribeLsp(input: LspEntity, signal?: AbortSignal): AsyncGenerator<LspEntity, void, unknown> {
    const session = await this.createSession(input, signal);
    yield* session.stream;
  }

  async createSession(
    input: LspEntity,
    signal?: AbortSignal,
  ): Promise<{
    stream: AsyncGenerator<LspEntity, void, unknown>;
    send: (message: unknown) => void;
    close: () => void;
  }> {
    const config = await this.resolveConfig(input);

    if (!input.rootPath) throw new BadRequestException('LSP rootPath is required');
    if (!config.command) throw new BadRequestException(`LSP command is required for languageId ${input.languageId}`);

    const rootUri = pathToFileURL(input.rootPath).toString();
    const managed = new ManagedLspProcess(
      spawn(config.command, config.args, {
        env: { ...globalThis.process.env, ...config.env },
      }),
    );
    const stop = () => this.destroyProcess(managed);
    const onError = (error: Error) => {
      managed.error = error;
      stop();
    };

    signal?.addEventListener('abort', stop, { once: true });
    managed.process.once('exit', stop);
    managed.process.once('error', onError);
    if (typeof managed.process.stdin?.on === 'function') {
      managed.process.stdin.on('error', () => {});
    }
    managed.process.stdout?.on('data', (chunk: Buffer) => {
      managed.buffer = Buffer.concat([managed.buffer, chunk]);
      this.processBuffer(managed, config.languageId);
    });

    this.initialize(managed, input, config, rootUri);

    const stream = this.createMessageStream(managed, signal, stop, onError);

    return {
      stream,
      send: (message: unknown) => {
        if (!managed.destroyed) {
          this.writeMessage(managed, message);
        }
      },
      close: () => {
        this.destroyProcess(managed);
      },
    };
  }

  private waitForMessage(managed: ManagedLspProcess, signal?: AbortSignal): Promise<void> {
    return new Promise<void>((resolve) => {
      managed.notify = resolve;
      if (managed.messages.length > 0 || managed.destroyed || signal?.aborted) {
        managed.notify = undefined;
        resolve();
      }
    });
  }

  private isStreamOpen(managed: ManagedLspProcess, signal?: AbortSignal): boolean {
    return !managed.destroyed && !signal?.aborted;
  }

  private *drainMessages(managed: ManagedLspProcess): Generator<LspEntity, void, unknown> {
    while (managed.messages.length > 0) {
      const message = managed.messages.shift();
      if (message) yield message;
    }
  }

  private cleanupStream(managed: ManagedLspProcess, signal: AbortSignal | undefined, stop: () => void, onError: (error: Error) => void): void {
    signal?.removeEventListener('abort', stop);
    managed.process.off?.('error', onError);
    this.destroyProcess(managed);
  }

  private async *createMessageStream(
    managed: ManagedLspProcess,
    signal: AbortSignal | undefined,
    stop: () => void,
    onError: (error: Error) => void,
  ): AsyncGenerator<LspEntity, void, unknown> {
    try {
      while (this.isStreamOpen(managed, signal)) {
        yield* this.drainMessages(managed);
        if (!this.isStreamOpen(managed, signal)) break;
        await this.waitForMessage(managed, signal);
      }
      if (managed.error) throw managed.error;
    } finally {
      this.cleanupStream(managed, signal, stop, onError);
    }
  }

  private async resolveConfig(input: LspEntity): Promise<LspEntity> {
    for (const strategy of this.strategies) {
      const subscription = strategy.subscribeLsp(input);
      const result = await subscription.next();

      if (!result.done && result.value.command) {
        await subscription.return(undefined);
        return result.value;
      }
    }

    throw new BadRequestException(`No LSP strategy found for languageId ${input.languageId}`);
  }

  private initialize(managed: ManagedLspProcess, input: LspEntity, config: LspEntity, rootUri: string): void {
    this.writeMessage(managed, {
      jsonrpc: '2.0',
      id: managed.requestId++,
      method: 'initialize',
      params: {
        processId: globalThis.process.pid,
        rootUri,
        initializationOptions: config.initializationOptions,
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
        workspaceFolders: [{ uri: rootUri, name: input.rootPath?.split('/').pop() ?? 'workspace' }],
      },
    });
  }

  private destroyProcess(managed: ManagedLspProcess): void {
    if (managed.destroyed) return;

    managed.destroyed = true;
    managed.process.stdout?.removeAllListeners('data');
    managed.notify?.();
    managed.notify = undefined;

    try {
      if (!managed.error) {
        this.writeMessage(managed, { jsonrpc: '2.0', method: 'shutdown', id: managed.requestId++ });
        this.writeMessage(managed, { jsonrpc: '2.0', method: 'exit' });
      }
      managed.process.kill();
    } catch {
      try {
        managed.process.kill();
      } catch {
        /* process already stopped */
      }
    }
  }

  private writeMessage(managed: ManagedLspProcess, message: unknown): void {
    const body = JSON.stringify(message);
    const header = `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n`;
    managed.process.stdin?.write(header + body);
  }

  private processBuffer(managed: ManagedLspProcess, languageId: string): void {
    while (true) {
      const headerEnd = managed.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break;

      const header = managed.buffer.slice(0, headerEnd).toString('utf8');
      const match = header.match(/Content-Length:\s*(\d+)/i);
      if (!match) break;

      const contentLength = Number.parseInt(match[1], 10);
      const bodyStart = headerEnd + 4;
      const bodyEnd = bodyStart + contentLength;

      if (managed.buffer.length < bodyEnd) break;

      const body = managed.buffer.slice(bodyStart, bodyEnd).toString('utf8');
      managed.buffer = managed.buffer.slice(bodyEnd);

      try {
        managed.messages.push(LspEntity.message(languageId, JSON.parse(body)));
        managed.notify?.();
        managed.notify = undefined;
      } catch {
        /* ignore malformed LSP payload */
      }
    }
  }
}
