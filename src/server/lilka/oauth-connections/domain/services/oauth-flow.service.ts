import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getOAuthConfig, type OAuthProviderConfig } from '../config/oauth-providers.config';

const CALLBACK_PATH = '/auth/callback';
const CALLBACK_PORTS = [1455, 1457] as const;
const CODEX_ORIGINATOR = 'codex_cli_rs';

export type OAuthTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn?: number;
  idToken?: string;
};

type PendingFlow = {
  config: OAuthProviderConfig;
  codeVerifier: string;
  state: string;
  redirectUri: string;
  server: Server;
  resolve: (tokens: OAuthTokens) => void;
  reject: (err: Error) => void;
};

@Injectable()
export class OAuthFlowService {
  private pendingFlow: PendingFlow | null = null;

  constructor(
    @InjectPinoLogger(OAuthFlowService.name)
    private readonly logger: PinoLogger,
  ) {}

  async initiateFlow(providerName: string): Promise<{ authUrl: string | null; externalBrowserOpened: boolean }> {
    const config = getOAuthConfig(providerName);
    if (!config) throw new Error(`No OAuth config for provider: ${providerName}`);
    if (config.strategy !== 'authorization_code_pkce') throw new Error(`OAuth strategy ${config.strategy} does not use the authorization-code flow.`);

    if (this.pendingFlow) {
      this.pendingFlow.server.close();
      this.pendingFlow.reject(new Error('Flow cancelled by new request'));
      this.pendingFlow = null;
    }

    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');

    const { port, server } = await this.startLoopbackServer();
    const redirectUri = `http://localhost:${port}${CALLBACK_PATH}`;
    const state = randomBytes(32).toString('base64url');

    const params = new URLSearchParams([
      ['response_type', 'code'],
      ['client_id', config.clientId],
      ['redirect_uri', redirectUri],
      ['scope', config.scopes.join(' ')],
      ['code_challenge', codeChallenge],
      ['code_challenge_method', 'S256'],
      ['id_token_add_organizations', 'true'],
      ['codex_cli_simplified_flow', 'true'],
      ['state', state],
      ['originator', CODEX_ORIGINATOR],
    ]);

    const authUrl = `${config.authorizeUrl}?${params}`;

    this.pendingFlow = {
      config,
      codeVerifier,
      state,
      redirectUri,
      server,
      resolve: () => {},
      reject: () => {},
    };

    this.logger.info(`OAuth flow initiated for ${providerName}, listening on port ${port}`);
    return { authUrl, externalBrowserOpened: false };
  }

  waitForCallback(): Promise<OAuthTokens> {
    const flow = this.pendingFlow;
    if (!flow) return Promise.reject(new Error('No pending OAuth flow'));

    return new Promise((resolve, reject) => {
      flow.resolve = resolve;
      flow.reject = reject;

      setTimeout(
        () => {
          if (this.pendingFlow === flow) {
            flow.server.close();
            this.pendingFlow = null;
            reject(new Error('OAuth flow timed out (5 minutes)'));
          }
        },
        5 * 60 * 1000,
      );
    });
  }

  private async startLoopbackServer(): Promise<{ port: number; server: Server }> {
    for (const port of CALLBACK_PORTS) {
      try {
        const server = await this.listenOnPort(port);
        return { port, server };
      } catch (err) {
        this.logger.warn(`OAuth callback port ${port} unavailable: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    throw new Error(`OAuth callback ports unavailable: ${CALLBACK_PORTS.join(', ')}`);
  }

  private listenOnPort(port: number): Promise<Server> {
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => this.handleCallback(req, res));
      const onError = (err: Error) => {
        server.close();
        reject(err);
      };

      server.once('error', onError);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', onError);
        resolve(server);
      });
    });
  }

  private async handleCallback(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.pendingFlow || !req.url?.startsWith(CALLBACK_PATH)) {
      res.writeHead(404);
      res.end();
      return;
    }

    const url = new URL(req.url, 'http://localhost');
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const error = url.searchParams.get('error');
    const flow = this.pendingFlow;

    if (error || !code || state !== flow.state) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body><h1>Authentication failed</h1><p>You can close this window.</p></body></html>');
      flow.server.close();
      flow.reject(new Error(error || (state !== flow.state ? 'Invalid OAuth state received' : 'No authorization code received')));
      this.clearPendingFlow(flow);
      return;
    }

    try {
      const tokens = await this.exchangeCodeForTokens(flow, code);
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body><h1>Connected!</h1><p>You can close this window and return to Lilka.</p></body></html>');
      flow.server.close();
      flow.resolve(tokens);
      this.clearPendingFlow(flow);
    } catch (err) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body><h1>Error</h1><p>Token exchange failed. Please try again.</p></body></html>');
      flow.server.close();
      flow.reject(err instanceof Error ? err : new Error(String(err)));
      this.clearPendingFlow(flow);
    }
  }

  private async exchangeCodeForTokens(flow: PendingFlow, code: string): Promise<OAuthTokens> {
    const { config, codeVerifier, redirectUri } = flow;

    const body = new URLSearchParams([
      ['grant_type', 'authorization_code'],
      ['code', code],
      ['redirect_uri', redirectUri],
      ['client_id', config.clientId],
      ['code_verifier', codeVerifier],
    ]);

    const response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Token exchange failed (${response.status}): ${text}`);
    }

    const data = (await response.json()) as Record<string, unknown>;
    if (typeof data.access_token !== 'string' || !data.access_token) {
      throw new Error('Token exchange response did not include an access token');
    }
    if (typeof data.refresh_token !== 'string' || !data.refresh_token) {
      throw new Error('Token exchange response did not include a refresh token');
    }
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in as number | undefined,
      idToken: data.id_token as string | undefined,
    };
  }

  private clearPendingFlow(flow: PendingFlow): void {
    if (this.pendingFlow === flow) {
      this.pendingFlow = null;
    }
  }
}
