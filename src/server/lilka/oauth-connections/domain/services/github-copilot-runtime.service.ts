import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { CopilotClient, type GetAuthStatusResponse, type ModelInfo, RuntimeConnection } from '@github/copilot-sdk';
import { Injectable } from '@nestjs/common';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';
import type { OAuthConnectionStatus } from '../entities/oauth-connection.entity';

const LOGIN_TIMEOUT_MS = 5 * 60_000;
const require = createRequire(__filename);

export type GitHubCopilotLoginResult = {
  auth: GetAuthStatusResponse;
  models: ModelInfo[];
};

@Injectable()
export class GitHubCopilotRuntimeService {
  private pendingLogin: Promise<void> | null = null;

  get baseDirectory(): string {
    return path.join(resolveLilkaDataDirectory(), 'copilot');
  }

  resolveCliPath(): string {
    const configured = process.env.LILKA_COPILOT_CLI_PATH?.trim();
    if (configured) {
      if (!existsSync(configured)) throw new Error(`COPILOT_RUNTIME_MISSING: ${configured}`);
      return configured;
    }

    const platformName = process.platform === 'linux' ? 'linux' : process.platform;
    const packageName = `@github/copilot-${platformName}-${process.arch}`;
    try {
      const resolved = require.resolve(packageName);
      if (existsSync(resolved)) return resolved;
    } catch {
      // The actionable error below is shared by development and packaged builds.
    }
    throw new Error(`COPILOT_RUNTIME_MISSING: unable to resolve ${packageName}`);
  }

  initiateLogin(): void {
    if (this.pendingLogin) throw new Error('A GitHub Copilot login is already in progress.');
    const cliPath = this.resolveCliPath();
    const env = this.runtimeEnvironment();
    this.pendingLogin = new Promise<void>((resolve, reject) => {
      const child = spawn(cliPath, ['login', '--web-flow'], {
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let output = '';
      const append = (chunk: Buffer) => {
        output = `${output}${chunk.toString()}`.slice(-8_000);
      };
      child.stdout?.on('data', append);
      child.stderr?.on('data', append);
      const timeout = setTimeout(() => child.kill('SIGTERM'), LOGIN_TIMEOUT_MS);
      child.once('error', (error) => {
        clearTimeout(timeout);
        reject(new Error(`COPILOT_RUNTIME_ERROR: ${error.message}`));
      });
      child.once('exit', (code, signal) => {
        clearTimeout(timeout);
        if (code === 0) resolve();
        else reject(new Error(`COPILOT_LOGIN_FAILED: ${output.trim() || `process exited with ${code ?? signal}`}`));
      });
    });
  }

  async completeLogin(): Promise<GitHubCopilotLoginResult> {
    const pendingLogin = this.pendingLogin;
    if (!pendingLogin) throw new Error('No GitHub Copilot login is in progress.');
    try {
      await pendingLogin;
      return await this.inspectAccount();
    } finally {
      if (this.pendingLogin === pendingLogin) this.pendingLogin = null;
    }
  }

  async inspectAccount(): Promise<GitHubCopilotLoginResult> {
    return this.withClient(async (client) => {
      const auth = await client.getAuthStatus();
      if (!auth.isAuthenticated) throw new Error(auth.statusMessage || 'COPILOT_AUTH_REQUIRED');
      const models = (await client.listModels()).filter((model) => model.policy?.state !== 'disabled');
      if (models.length === 0) throw new Error('COPILOT_SUBSCRIPTION_UNAVAILABLE: no models are enabled for this account.');
      return { auth, models };
    });
  }

  async withClient<T>(operation: (client: CopilotClient) => Promise<T>, workingDirectory?: string): Promise<T> {
    const client = this.createClient(workingDirectory);
    try {
      await client.start();
      return await operation(client);
    } finally {
      await this.stopClient(client);
    }
  }

  createClient(workingDirectory?: string): CopilotClient {
    return new CopilotClient({
      connection: RuntimeConnection.forStdio({
        path: this.resolveCliPath(),
        env: this.runtimeEnvironment(),
      }),
      mode: 'empty',
      baseDirectory: this.baseDirectory,
      workingDirectory,
      useLoggedInUser: true,
      logLevel: 'error',
    });
  }

  async stopClient(client: CopilotClient): Promise<void> {
    const errors = await client.stop().catch((error) => [error instanceof Error ? error : new Error(String(error))]);
    if (errors.length) await client.forceStop().catch(() => undefined);
  }

  connectionStatusForError(error: unknown): OAuthConnectionStatus | null {
    const message = error instanceof Error ? error.message : String(error);
    if (/COPILOT_AUTH_REQUIRED|not authenticated|authentication required|unauthorized/i.test(message)) return 'requires_reauth';
    if (/COPILOT_SUBSCRIPTION_UNAVAILABLE|subscription|entitlement|policy.*disabled/i.test(message)) return 'subscription_unavailable';
    if (/COPILOT_RUNTIME_MISSING|COPILOT_RUNTIME_ERROR|protocol.*version|incompatible/i.test(message)) return 'runtime_error';
    return null;
  }

  private runtimeEnvironment(): Record<string, string> {
    const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    env.COPILOT_HOME = this.baseDirectory;
    // Explicit account login must never silently consume unrelated shell credentials.
    delete env.COPILOT_GITHUB_TOKEN;
    delete env.GH_TOKEN;
    delete env.GITHUB_TOKEN;
    return env;
  }
}
