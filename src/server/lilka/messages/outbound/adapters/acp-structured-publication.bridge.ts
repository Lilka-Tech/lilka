import { randomUUID } from 'node:crypto';
import { constants, copyFileSync, lstatSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import Ajv from 'ajv/dist/2020';
import type { StructuredPublicationDefinition } from '../../domain/services/structured-publication-session';
import { resolveAcpMcpScript } from './acp-mcp-script-path';

/** Only receives one schema-validated result; never dispatches application tools. */
export class AcpStructuredPublicationBridge {
  private readonly token = randomUUID();
  private server?: Server;
  private copiedScript?: string;
  private attempts = 0;
  private failed = false;
  private readonly sockets = new Set<Socket>();
  constructor(private readonly definition: StructuredPublicationDefinition) {}
  async open(options: { isolatedCwd?: string } = {}) {
    if (this.server || this.copiedScript) throw new Error('Publication bridge already open');
    try {
      let script = resolveAcpMcpScript('acp-workspace-mcp');
      if (options.isolatedCwd) {
        const scope = realpathSync(options.isolatedCwd);
        const stat = lstatSync(options.isolatedCwd);
        if (
          stat.isSymbolicLink() ||
          !stat.isDirectory() ||
          dirname(scope) !== realpathSync(tmpdir()) ||
          !basename(scope).startsWith('lilka-memory-evaluation-') ||
          (stat.mode & 0o077) !== 0 ||
          (typeof process.getuid === 'function' && stat.uid !== process.getuid())
        )
          throw new Error('Publication helper requires a private owned evaluation directory');
        const source = lstatSync(script);
        if (!source.isFile() || source.isSymbolicLink()) throw new Error('Trusted publication helper unavailable');
        const destination = join(scope, `lilka-publication-${randomUUID()}.${script.endsWith('.js') ? 'js' : 'ts'}`);
        copyFileSync(script, destination, constants.COPYFILE_EXCL);
        script = destination;
        this.copiedScript = destination;
      }
      const validate = new Ajv({ strict: false, validateFormats: false }).compile(this.definition.inputSchema);
      this.server = createServer(async (request, response) => {
        const send = (status: number, value: unknown) => {
          response.writeHead(status, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify(value));
        };
        if (request.headers.authorization !== `Bearer ${this.token}`) {
          send(401, { error: 'Unauthorized' });
          return;
        }
        if (request.method === 'GET' && request.url === '/tools') {
          send(200, {
            tools: [
              {
                name: this.definition.name,
                description: 'Publish exactly one complete validated result. This is the only authoritative output; prose is not a publication.',
                inputSchema: this.definition.inputSchema,
              },
            ],
          });
          return;
        }
        if (request.method !== 'POST' || request.url !== '/execute') {
          send(404, { error: 'Not found' });
          return;
        }
        try {
          if (this.failed || ++this.attempts !== 1) throw new Error('Publication must occur exactly once');
          let text = '';
          for await (const chunk of request) {
            text += chunk.toString();
            if (Buffer.byteLength(text) > 1024 * 1024) throw new Error('Publication exceeds limit');
          }
          const input = JSON.parse(text);
          if (
            input.name !== this.definition.name ||
            !input.arguments ||
            typeof input.arguments !== 'object' ||
            Array.isArray(input.arguments) ||
            Object.keys(input.arguments).some((key) => key.startsWith('__active')) ||
            !validate(input.arguments)
          )
            throw new Error('Invalid publication');
          await this.definition.publish(input.arguments);
          send(200, { result: { published: true } });
        } catch (error) {
          this.failed = true;
          this.definition.reject('Invalid or repeated publication');
          send(400, { error: error instanceof Error ? error.message : 'Invalid publication' });
        }
      });
      this.server.requestTimeout = 10000;
      this.server.headersTimeout = 5000;
      this.server.setTimeout(5000, (socket) => socket.destroy());
      this.server.on('connection', (socket) => {
        this.sockets.add(socket);
        socket.once('close', () => this.sockets.delete(socket));
      });
      await new Promise<void>((resolve, reject) => {
        this.server!.once('error', reject);
        this.server!.listen(0, '127.0.0.1', resolve);
      });
      const address = this.server.address();
      if (!address || typeof address === 'string') throw new Error('Publication bridge unavailable');
      return {
        type: 'stdio' as const,
        name: 'lilka-publication',
        command: realpathSync(process.execPath),
        args: [script],
        env: [
          { name: 'LILKA_WORKSPACE_URL', value: `http://127.0.0.1:${address.port}` },
          { name: 'LILKA_WORKSPACE_TOKEN', value: this.token },
        ],
      };
    } catch (error) {
      await this.close();
      throw error;
    }
  }
  async close() {
    const server = this.server;
    this.server = undefined;
    try {
      if (server) {
        for (const socket of this.sockets) socket.destroy();
        this.sockets.clear();
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error && (error as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING' ? reject(error) : resolve()));
          server.closeAllConnections();
        });
      }
    } finally {
      if (this.copiedScript) {
        rmSync(this.copiedScript, { force: true });
        this.copiedScript = undefined;
      }
    }
  }
}
