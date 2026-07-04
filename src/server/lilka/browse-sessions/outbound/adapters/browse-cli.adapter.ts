import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import type { BrowseSessionEntity } from '../../domain/entities/browse-session.entity';
import type { BrowseCliResult, BrowseCliTargetOptions } from '../../domain/types/browse-session.types';

const DEFAULT_BROWSE_TIMEOUT_MS = 30_000;
const DEFAULT_BROWSE_MAX_BUFFER = 8 * 1024 * 1024;

export type BrowseScreenshotResult = {
  type: 'image';
  mimeType: 'image/png' | 'image/jpeg';
  data: string;
  path: string;
};

@Injectable()
export class BrowseCliAdapter {
  constructor(
    @InjectPinoLogger(BrowseCliAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async doctor(abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    return this.run(['doctor'], {}, abortSignal);
  }

  async status(session: BrowseSessionEntity, abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    return this.run(['status'], this.sessionOptions(session), abortSignal);
  }

  async stop(session: BrowseSessionEntity, abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    return this.run(['stop'], this.sessionOptions(session), abortSignal);
  }

  async open(
    session: BrowseSessionEntity,
    url: string,
    options: { wait?: string; headed?: boolean; timeoutMs?: number } = {},
    abortSignal?: AbortSignal,
  ): Promise<BrowseCliResult> {
    const args = ['open', url];
    if (options.wait) args.push('--wait', options.wait);
    return this.run(args, this.sessionOptions(session, { headed: options.headed, timeoutMs: options.timeoutMs }), abortSignal);
  }

  async snapshot(
    session: BrowseSessionEntity,
    options: { compact?: boolean; filter?: string; maxDepth?: number; timeoutMs?: number } = {},
    abortSignal?: AbortSignal,
  ): Promise<BrowseCliResult> {
    const args = ['snapshot'];
    if (options.compact) args.push('--compact');
    if (options.filter) args.push('--filter', options.filter);
    if (options.maxDepth) args.push('--max-depth', String(options.maxDepth));
    return this.run(args, this.sessionOptions(session, { timeoutMs: options.timeoutMs }), abortSignal);
  }

  async click(session: BrowseSessionEntity, target: string, abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    return this.run(['click', target], this.sessionOptions(session), abortSignal);
  }

  async fill(
    session: BrowseSessionEntity,
    target: string,
    value: string,
    options: { pressEnter?: boolean } = {},
    abortSignal?: AbortSignal,
  ): Promise<BrowseCliResult> {
    const args = ['fill', target, value];
    if (options.pressEnter) args.push('--press-enter');
    return this.run(args, this.sessionOptions(session), abortSignal);
  }

  async type(session: BrowseSessionEntity, text: string, abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    return this.run(['type', text], this.sessionOptions(session), abortSignal);
  }

  async press(session: BrowseSessionEntity, key: string, abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    return this.run(['press', key], this.sessionOptions(session), abortSignal);
  }

  async select(
    session: BrowseSessionEntity,
    target: string,
    value: string,
    options: { byValue?: boolean } = {},
    abortSignal?: AbortSignal,
  ): Promise<BrowseCliResult> {
    const args = ['select', target, value];
    if (options.byValue) args.push('--value');
    return this.run(args, this.sessionOptions(session), abortSignal);
  }

  async wait(
    session: BrowseSessionEntity,
    kind: 'load' | 'selector' | 'timeout',
    value: string,
    options: { state?: string; timeoutMs?: number } = {},
    abortSignal?: AbortSignal,
  ): Promise<BrowseCliResult> {
    const args = ['wait', kind, value];
    if (options.state) args.push('--state', options.state);
    if (options.timeoutMs) args.push('--timeout', String(options.timeoutMs));
    return this.run(args, this.sessionOptions(session, { timeoutMs: options.timeoutMs }), abortSignal);
  }

  async get(session: BrowseSessionEntity, field: string, target?: string, abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    const args = ['get', field];
    if (target) args.push(target);
    return this.run(args, this.sessionOptions(session), abortSignal);
  }

  async screenshot(
    session: BrowseSessionEntity,
    options: { fullPage?: boolean; type?: 'png' | 'jpeg'; quality?: number; timeoutMs?: number } = {},
    abortSignal?: AbortSignal,
  ): Promise<BrowseScreenshotResult> {
    const type = options.type ?? 'png';
    const path = join(tmpdir(), `lilka-browse-${session.id}-${Date.now()}.${type}`);
    const args = ['screenshot', '--path', path, '--type', type];
    if (options.fullPage) args.push('--full-page');
    if (options.quality) args.push('--quality', String(options.quality));
    await this.run(args, this.sessionOptions(session, { timeoutMs: options.timeoutMs }), abortSignal);
    const data = await readFile(path);
    return {
      type: 'image',
      mimeType: type === 'jpeg' ? 'image/jpeg' : 'image/png',
      data: data.toString('base64'),
      path,
    };
  }

  async tab(session: BrowseSessionEntity, action: 'list' | 'new' | 'switch' | 'close', value?: string, abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    const args = ['tab', action];
    if (value) args.push(value);
    return this.run(args, this.sessionOptions(session), abortSignal);
  }

  async network(session: BrowseSessionEntity, action: 'on' | 'off' | 'path' | 'clear', abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    return this.run(['network', action], this.sessionOptions(session), abortSignal);
  }

  async skills(action: 'list' | 'find' | 'add', query?: string, abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    const args = ['skills', action];
    if (query) args.push(query);
    return this.run(args, {}, abortSignal);
  }

  async assertInstalled(): Promise<void> {
    let lastError: unknown;
    for (const command of this.commandCandidates()) {
      try {
        await ExecHelper.execFile(command, ['--version'], { timeout: 10_000, maxBuffer: 64 * 1024 });
        return;
      } catch (error) {
        lastError = error;
        if (!this.isMissingCommandError(error)) throw error;
      }
    }
    throw new Error(`browse CLI not found or not executable. Install it with: npm install -g browse. ${this.getErrorMessage(lastError)}`);
  }

  private async run(args: string[], options: Partial<BrowseCliTargetOptions>, abortSignal?: AbortSignal): Promise<BrowseCliResult> {
    const fullArgs = [...args, ...this.toTargetArgs(options)];
    this.logger.info(`browse ${this.redact(fullArgs).join(' ')}`);
    let lastError: unknown;
    for (const command of this.commandCandidates()) {
      try {
        const result = await ExecHelper.execFile(command, fullArgs, {
          abortSignal,
          timeout: options.timeoutMs ?? DEFAULT_BROWSE_TIMEOUT_MS,
          maxBuffer: DEFAULT_BROWSE_MAX_BUFFER,
          env: this.buildEnv(),
        });
        return {
          ...result,
          stdout: this.redactText(result.stdout),
          stderr: this.redactText(result.stderr),
          command: `browse ${this.redact(fullArgs).join(' ')}`,
        };
      } catch (error) {
        lastError = error;
        if (!this.isMissingCommandError(error)) break;
      }
    }
    throw new Error(this.toCliError(lastError, fullArgs));
  }

  private commandCandidates(): string[] {
    const candidates = ['browse'];
    if (process.env.BROWSE_CLI_PATH?.trim()) candidates.unshift(process.env.BROWSE_CLI_PATH.trim());
    if (process.env.npm_config_prefix?.trim()) candidates.push(`${process.env.npm_config_prefix.trim()}/bin/browse`);
    return Array.from(new Set(candidates));
  }

  private isMissingCommandError(error: unknown): boolean {
    const message = this.getErrorMessage(error);
    if (message.includes('ENOENT') || message.includes('spawn browse')) return true;
    if (error && typeof error === 'object' && 'code' in error) {
      return (error as { code?: unknown }).code === 'ENOENT';
    }
    return false;
  }

  private sessionOptions(session: BrowseSessionEntity, overrides: Partial<BrowseCliTargetOptions> = {}): BrowseCliTargetOptions {
    return {
      session: session.cliSessionName,
      target: session.target,
      headless: session.headless,
      cdp: session.metadata?.cdp ?? null,
      ...overrides,
    };
  }

  private toTargetArgs(options: Partial<BrowseCliTargetOptions>): string[] {
    const args: string[] = [];
    if (options.session) args.push('--session', options.session);
    if (options.target === 'local') args.push('--local');
    if (options.target === 'remote') args.push('--remote');
    if (options.target === 'auto-connect') args.push('--auto-connect');
    if (options.target === 'cdp' && options.cdp) args.push('--cdp', options.cdp);
    if (options.targetId) args.push('--target-id', options.targetId);
    if (options.headed === true) args.push('--headed');
    else if (options.headless === true) args.push('--headless');
    return args;
  }

  private buildEnv(): NodeJS.ProcessEnv {
    return { ...process.env };
  }

  private toCliError(error: unknown, args: string[]): string {
    const message = this.getErrorMessage(error);
    const stdout = this.getErrorOutput(error, 'stdout');
    const stderr = this.getErrorOutput(error, 'stderr');
    const details = [message, stdout, stderr]
      .filter(Boolean)
      .map((item) => this.redactText(item))
      .join('\n');
    if (message.includes('ENOENT') || message.includes('spawn browse')) {
      return `browse CLI not found. Install it with: npm install -g browse. Command: browse ${this.redact(args).join(' ')}`;
    }
    return `browse CLI failed. Command: browse ${this.redact(args).join(' ')}\n${details}`;
  }

  private getErrorMessage(error: unknown): string {
    return error instanceof Error && error.message.trim() ? error.message : String(error);
  }

  private getErrorOutput(error: unknown, key: 'stdout' | 'stderr'): string {
    if (error && typeof error === 'object' && key in error) {
      const value = (error as { stdout?: unknown; stderr?: unknown })[key];
      return typeof value === 'string' ? value : '';
    }
    return '';
  }

  private redact(args: string[]): string[] {
    return args.map((arg) => this.redactText(arg));
  }

  private redactText(value: string): string {
    return value
      .replace(/bb_live_[A-Za-z0-9._-]+/g, '[REDACTED_BROWSERBASE_API_KEY]')
      .replace(/(authorization:\s*bearer\s+)[^\s\\n]+/gi, '$1[REDACTED]')
      .replace(/(cookie:\s*)[^\n]+/gi, '$1[REDACTED]')
      .replace(/(set-cookie:\s*)[^\n]+/gi, '$1[REDACTED]');
  }
}
