import { execFile } from 'node:child_process';
import { BadRequestException, Injectable } from '@nestjs/common';

export class GithubRequestError extends Error {
  constructor(
    readonly status: number | undefined,
    message: string,
  ) {
    super(message);
  }
}

/** Uses the user's existing gh login. Credentials never pass through a renderer or response. */
@Injectable()
export class GhGithubClient {
  async request<T>(method: string, endpoint: string, body?: unknown): Promise<T> {
    const args = ['api', '--hostname', 'github.com', '--method', method, endpoint];
    if (body !== undefined) args.push('--input', '-');
    return new Promise<T>((resolve, reject) => {
      const child = execFile(
        'gh',
        args,
        { timeout: 30_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GH_DEBUG: '', GH_PROMPT_DISABLED: '1' } },
        (error, stdout, stderr) => {
          if (error) {
            const status = /HTTP (\d{3})/.exec(stderr)?.[1];
            // gh stderr can contain remote data; do not return it or a full command.
            reject(
              new GithubRequestError(
                status ? Number(status) : undefined,
                status
                  ? `GitHub request failed (HTTP ${status}). Check repository access and branch protection.`
                  : 'GitHub CLI is unavailable or not authenticated. Run gh auth login and try again.',
              ),
            );
            return;
          }
          try {
            resolve(stdout.trim() ? (JSON.parse(stdout) as T) : (undefined as T));
          } catch {
            reject(new BadRequestException('GitHub returned an invalid response.'));
          }
        },
      );
      child.stdin?.on('error', () => {});
      child.stdin?.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
}
