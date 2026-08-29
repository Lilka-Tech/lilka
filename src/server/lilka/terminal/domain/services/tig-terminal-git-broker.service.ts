import { randomBytes } from 'node:crypto';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import { join, relative, resolve } from 'node:path';
import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { TigSessionEntity } from '@/server/lilka/tig/domain/entities/tig-session.entity';
import { GitMutationGrantService, type GitMutationGrant } from '@/server/lilka/tig/domain/services/git-mutation-grant.service';
import { TigGitGatewayService } from '@/server/lilka/tig/domain/services/tig-git-gateway.service';
import { TigGitOperationCatalogService } from '@/server/lilka/tig/domain/services/tig-git-operation-catalog.service';
import { TigWorkspaceLayoutService } from '@/server/lilka/tig/domain/services/tig-workspace-layout.service';

type BrokerGrant = { terminalSessionId: string; scopeId: string; grant: GitMutationGrant; tokenFile: string };

@Injectable()
export class TigTerminalGitBrokerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private server?: Server;
  private readonly grantsByToken = new Map<string, BrokerGrant>();
  private socketPath = '';
  private wrapperDirectory = '';

  constructor(
    @InjectRepository(TigSessionEntity) private readonly sessions: Repository<TigSessionEntity>,
    private readonly grants: GitMutationGrantService,
    private readonly gateway: TigGitGatewayService,
    private readonly catalog: TigGitOperationCatalogService,
    private readonly layout: TigWorkspaceLayoutService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const runtime = join(this.layout.storageRoot(), 'runtime');
    this.socketPath = join(runtime, 'git-gateway.sock');
    this.wrapperDirectory = join(runtime, 'bin');
    await mkdir(this.wrapperDirectory, { recursive: true });
    await rm(this.socketPath, { force: true });
    const wrapper = join(this.wrapperDirectory, 'git');
    await writeFile(wrapper, this.wrapperSource());
    await chmod(wrapper, 0o700);
    const zshDirectory = join(runtime, 'zsh');
    await mkdir(zshDirectory, { recursive: true });
    await writeFile(join(zshDirectory, '.zshrc'), `[[ -f "$HOME/.zshrc" ]] && source "$HOME/.zshrc"\nexport PATH="${this.wrapperDirectory}:$PATH"\n`);
    this.server = createServer((socket) => this.accept(socket));
    await new Promise<void>((resolve, reject) => this.server!.once('error', reject).listen(this.socketPath, resolve));
    await chmod(this.socketPath, 0o600);
  }

  async onApplicationShutdown(): Promise<void> {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()) ?? resolve());
    await rm(this.socketPath, { force: true });
  }

  async authorize(terminalSessionId: string, scopeId: string, workspacePath: string): Promise<Record<string, string>> {
    const token = randomBytes(32).toString('hex');
    const tokenFile = join(workspacePath, '.lilka-tig-git-token');
    await writeFile(tokenFile, token, { mode: 0o600 });
    const grant = this.grants.issueTerminal({ terminalSessionId, scopeId });
    this.grantsByToken.set(token, { terminalSessionId, scopeId, grant, tokenFile });
    return {
      PATH: `${this.wrapperDirectory}:${process.env.PATH ?? '/usr/bin:/bin'}`,
      LILKA_TIG_GIT_SOCKET: this.socketPath,
      LILKA_TIG_GIT_TOKEN_FILE: tokenFile,
      ZDOTDIR: join(this.layout.storageRoot(), 'runtime', 'zsh'),
    };
  }

  revoke(terminalSessionId: string, scopeId: string): void {
    for (const [token, value] of this.grantsByToken) if (value.terminalSessionId === terminalSessionId) {
      this.grantsByToken.delete(token);
      void rm(value.tokenFile, { force: true });
    }
    this.grants.revoke(`terminal:${terminalSessionId}`, scopeId);
  }

  private accept(socket: Socket): void {
    let input = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => { input += chunk; if (input.includes('\n')) void this.handle(socket, input.slice(0, input.indexOf('\n'))); });
  }

  private async handle(socket: Socket, line: string): Promise<void> {
    try {
      const request = JSON.parse(line) as { token?: string; args?: string[]; cwd?: string };
      const authorization = request.token ? this.grantsByToken.get(request.token) : null;
      if (!authorization || !Array.isArray(request.args) || typeof request.cwd !== 'string') throw new Error('TIG terminal Git authorization is invalid or expired.');
      if (request.args.some((arg) => arg === '--git-dir' || arg.startsWith('--git-dir=') || arg === '--work-tree' || arg.startsWith('--work-tree=')))
        throw new Error('Direct Git directory/work-tree overrides are blocked in a TIG Terminal.');
      const effectiveCwd = this.effectiveCwd(request.cwd, request.args);
      if (request.args.some((arg) => arg === '--global' || arg === '--system' || arg === '--file' || arg.startsWith('--file=')))
        throw new Error('A TIG Terminal não pode modificar configuração Git global, de sistema ou arquivo externo.');
      const operation = await this.resolveOperation(effectiveCwd, request.args);
      if (!operation) throw new Error('Git mutation is not recognized by the TIG operation catalog.');
      const session = await this.resolveSession(authorization.scopeId, effectiveCwd);
      const result = await this.gateway.execute({
        grant: authorization.grant, operation: operation.operation, args: request.args, cwd: effectiveCwd,
        repositoryId: session.repositoryId,
        execute: () => ExecHelper.execFile('/usr/bin/git', request.args!, { cwd: request.cwd!, timeout: 10 * 60_000 }),
      });
      socket.end(`${JSON.stringify(result)}\n`);
    } catch (error) {
      socket.end(`${JSON.stringify({ exitCode: 1, stdout: '', stderr: error instanceof Error ? error.message : String(error) })}\n`);
    }
  }

  private async resolveOperation(cwd: string, args: string[]) {
    const direct = this.catalog.resolveArgv(args);
    if (direct) return direct;
    const subcommand = args.find((value) => !value.startsWith('-'));
    if (!subcommand) return null;
    const alias = await ExecHelper.execFile('/usr/bin/git', ['config', '--get', `alias.${subcommand}`], { cwd, timeout: 5_000 });
    if (alias.exitCode !== 0 || !alias.stdout.trim()) return null;
    if (alias.stdout.trim().startsWith('!')) throw new Error('Shell Git aliases are blocked in a TIG Terminal because they bypass operation provenance.');
    const expanded = alias.stdout.trim().split(/\s+/);
    const index = args.indexOf(subcommand);
    return this.catalog.resolveArgv([...args.slice(0, index), ...expanded, ...args.slice(index + 1)]);
  }

  private effectiveCwd(initial: string, args: string[]): string {
    let cwd = initial;
    for (let index = 0; index < args.length; index += 1) {
      if (args[index] === '-C' && args[index + 1]) { cwd = resolve(cwd, args[index + 1]); index += 1; }
    }
    return cwd;
  }

  private async resolveSession(scopeId: string, cwd: string): Promise<TigSessionEntity> {
    const candidates = await this.sessions.findBy({ scopeId });
    const match = candidates
      .filter((session) => { const path = relative(session.workspacePath, cwd); return path === '' || !path.startsWith('..'); })
      .sort((a, b) => b.workspacePath.length - a.workspacePath.length)[0];
    if (!match) throw new Error('Current directory is outside the TIG terminal scope.');
    return match;
  }

  private wrapperSource(): string {
    return `#!/usr/bin/env bun
import { connect } from 'node:net';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const args = process.argv.slice(2);
const readOnly = new Set(['status','diff','log','show','blame','rev-parse','ls-files','ls-tree','show-ref','for-each-ref','describe','name-rev','cat-file','grep','shortlog','count-objects']);
let subcommand = '';
for (let index = 0; index < args.length; index += 1) { const value = args[index]; if (['-C','-c','--git-dir','--work-tree','--namespace'].includes(value)) { index += 1; continue; } if (value.startsWith('--git-dir=') || value.startsWith('--work-tree=') || value.startsWith('--namespace=')) continue; if (!value.startsWith('-')) { subcommand = value; break; } }
if (readOnly.has(subcommand) || (subcommand === 'remote' && !['add','remove','rename','set-head','set-branches','set-url','update','prune'].includes(args[args.indexOf(subcommand)+1] ?? '')) || (subcommand === 'config' && args.some((value) => ['--get','--get-all','--get-regexp','--list','-l'].includes(value)))) process.exit(spawnSync('/usr/bin/git', args, { stdio: 'inherit' }).status ?? 1);
const socketPath = join(dirname(dirname(import.meta.path)), 'git-gateway.sock');
let token = '';
let tokenDirectory = process.cwd();
while (true) { const candidate = join(tokenDirectory, '.lilka-tig-git-token'); if (existsSync(candidate)) { token = readFileSync(candidate, 'utf8').trim(); break; } const parent = dirname(tokenDirectory); if (parent === tokenDirectory) break; tokenDirectory = parent; }
if (!socketPath || !token) { console.error('TIG terminal Git authorization is unavailable.'); process.exit(1); }
const socket = connect(socketPath);
let response = '';
socket.setEncoding('utf8');
socket.on('connect', () => socket.write(JSON.stringify({ token, args, cwd: process.cwd() }) + '\\n'));
socket.on('data', (chunk) => response += chunk);
socket.on('end', () => { const result = JSON.parse(response); if (result.stdout) process.stdout.write(result.stdout); if (result.stderr) process.stderr.write(result.stderr); process.exit(result.exitCode ?? 1); });
socket.on('error', (error) => { console.error(error.message); process.exit(1); });
`;
  }
}
