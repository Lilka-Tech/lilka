import { ChildProcess, spawn } from 'node:child_process';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { DapContract } from '../../domain/contracts/dap.contract';

@Injectable()
export class DapAdapter implements DapContract {
  private process: ChildProcess | null = null;
  private seq = 1;
  private callbacks = new Map<number, { resolve: (val: any) => void; reject: (err: any) => void }>();
  private buffer = '';

  constructor(private readonly logger: PinoLogger) {}

  async launch(strategy: 'node' | 'python', file: string): Promise<void> {
    this.logger.info(`Launching DAP adapter with strategy: ${strategy} for file: ${file}`);
    if (this.process) throw new Error('DAP session already launched');
    
    if (strategy === 'node') {
      this.process = spawn('node', ['--inspect-brk', file]);
    } else if (strategy === 'python') {
      this.process = spawn('python', ['-m', 'debugpy', '--listen', '5678', '--wait-for-client', file]);
    } else {
      throw new Error(`Unsupported strategy: ${strategy}`);
    }

    this.process.stdout?.on('data', (data: Buffer) => this.handleData(data));
    this.process.stderr?.on('data', (data: Buffer) => {
      this.logger.error(`DAP stderr: ${data.toString()}`);
    });
    
    await this.sendRequest('initialize', {
      clientID: 'lilka-dap',
      adapterID: strategy,
    });
  }

  private handleData(data: Buffer) {
    this.buffer += data.toString();
    while (true) {
      const match = this.buffer.match(/^Content-Length: (\d+)\r\n\r\n/);
      if (!match) break;
      const length = parseInt(match[1], 10);
      const headerLength = match[0].length;
      if (this.buffer.length < headerLength + length) break;
      
      const body = this.buffer.substring(headerLength, headerLength + length);
      this.buffer = this.buffer.substring(headerLength + length);
      
      try {
        const msg = JSON.parse(body);
        if (msg.type === 'response' && this.callbacks.has(msg.request_seq)) {
          if (msg.success) {
            this.callbacks.get(msg.request_seq)!.resolve(msg.body);
          } else {
            this.callbacks.get(msg.request_seq)!.reject(new Error(msg.message));
          }
          this.callbacks.delete(msg.request_seq);
        }
      } catch (e) {
        this.logger.error(`Failed to parse DAP message: ${e}`);
      }
    }
  }

  private sendRequest(command: string, args?: any): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!this.process || !this.process.stdin) {
        return reject(new Error('Process not running'));
      }
      const requestSeq = this.seq++;
      const message = {
        seq: requestSeq,
        type: 'request',
        command,
        arguments: args,
      };
      this.callbacks.set(requestSeq, { resolve, reject });
      const json = JSON.stringify(message);
      this.process.stdin.write(`Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`);
    });
  }

  async setBreakpoints(file: string, lines: number[]): Promise<any> {
    this.logger.info(`Setting breakpoints in ${file} at lines ${lines.join(', ')}`);
    return this.sendRequest('setBreakpoints', {
      source: { path: file },
      breakpoints: lines.map(line => ({ line }))
    });
  }

  async continue(): Promise<any> {
    this.logger.info('Continuing DAP session');
    return this.sendRequest('continue', { threadId: 1 });
  }

  async step(): Promise<any> {
    this.logger.info('Stepping DAP session');
    return this.sendRequest('next', { threadId: 1 });
  }

  async evaluate(expression: string): Promise<any> {
    this.logger.info(`Evaluating expression: ${expression}`);
    return this.sendRequest('evaluate', { expression, frameId: 1 });
  }

  async stackTrace(): Promise<any> {
    this.logger.info('Getting stack trace');
    return this.sendRequest('stackTrace', { threadId: 1 });
  }

  async scopes(frameId: number): Promise<any> {
    this.logger.info(`Getting scopes for frame ${frameId}`);
    return this.sendRequest('scopes', { frameId });
  }

  async disconnect(): Promise<void> {
    this.logger.info('Disconnecting DAP session');
    if (this.process) {
      await this.sendRequest('disconnect').catch(() => {});
      this.process.kill();
      this.process = null;
    }
  }
}
