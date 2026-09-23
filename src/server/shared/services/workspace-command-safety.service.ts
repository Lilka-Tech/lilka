import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { readWorkspaceBundleRootsSync } from '@/server/shared/helpers/workspace-bundle.helper';
@Injectable()
export class WorkspaceCommandSafetyService {
  assertToolAllowed(_toolName: string): void {}

  assertShellCommandAllowed(_command: string): void {}

  assertExecutableAllowed(_command: string, _args: string[]): void {}

  sandboxShellCommand(command: string, workspaceCwd: string): string {
    const sandbox = this.sandboxProcess(workspaceCwd);
    return `${sandbox.shell} ${sandbox.args.map((arg) => this.shellQuote(arg)).join(' ')} /bin/zsh -lc ${this.shellQuote(`GIT_OPTIONAL_LOCKS=0 ${command}`)}`;
  }

  sandboxProcess(
    workspaceCwd: string,
    deniedReadPaths: string[] = [],
    allowedReadPaths: string[] = [],
  ): { shell: string; args: string[]; env: Record<string, string> } {
    if (process.platform !== 'darwin') {
      throw new BadRequestException({
        code: 'WORKSPACE_SANDBOX_UNAVAILABLE',
        message: `Mutable shell execution is blocked because Git metadata enforcement is unavailable on ${process.platform}.`,
      });
    }
    const root = realpathSync(resolve(workspaceCwd));
    const writableRoots = [root, ...readWorkspaceBundleRootsSync(root)].map((path) => this.sandboxLiteral(path));
    const allowedWorkspacePaths = `(require-any ${writableRoots.map((path) => `(subpath "${path}")`).join(' ')})`;
    const allowedReadRoots = allowedReadPaths.map((path) => this.sandboxLiteral(realpathSync(resolve(path))));
    const allowedHomeReads = `(require-any ${[...writableRoots, ...allowedReadRoots].map((path) => `(subpath "${path}")`).join(' ')})`;
    const rootArtifacts = basename(dirname(root)) === 'terminals' ? dirname(dirname(root)) : null;
    const deniedRootReads = rootArtifacts
      ? [`(deny file-read* (require-all (subpath "${this.sandboxLiteral(rootArtifacts)}") (require-not (subpath "${this.sandboxLiteral(root)}"))))`]
      : [];
    const deniedReads = deniedReadPaths.map((path) => `(deny file-read* (subpath "${this.sandboxLiteral(resolve(path))}"))`);
    const profile = [
      '(version 1)',
      '(allow default)',
      `(deny file-write* (require-not ${allowedWorkspacePaths}))`,
      `(deny file-read* (require-all (subpath "${this.sandboxLiteral(realpathSync(homedir()))}") (require-not ${allowedHomeReads})))`,
      ...deniedRootReads,
      ...deniedReads,
    ].join(' ');
    // biome-ignore lint/style/useNamingConvention: environment variable names are uppercase by contract.
    return { shell: '/usr/bin/sandbox-exec', args: ['-p', profile], env: { GIT_OPTIONAL_LOCKS: '0' } };
  }

  private sandboxLiteral(value: string): string {
    return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  }

  private shellQuote(value: string): string {
    return `'${value.replaceAll("'", `'"'"'`)}'`;
  }
}
