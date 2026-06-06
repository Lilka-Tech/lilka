import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getOAuthConfig, type OAuthProviderConfig } from '../config/oauth-providers.config';

export type OAuthTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn?: number;
  idToken?: string;
};

type PendingFlow = {
  config: OAuthProviderConfig;
  codeVerifier: string;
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

  async initiateFlow(providerName: string): Promise<{ authUrl: string }> {
    const config = getOAuthConfig(providerName);
    if (!config) throw new Error(`No OAuth config for provider: ${providerName}`);

    if (this.pendingFlow) {
      this.pendingFlow.server.close();
      this.pendingFlow.reject(new Error('Flow cancelled by new request'));
      this.pendingFlow = null;
    }

    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');

    const { port, server } = await this.startLoopbackServer();
    const redirectUri = `http://127.0.0.1:${port}/callback`;

    const params = new URLSearchParams([
      ['response_type', 'code'],
      ['client_id', config.clientId],
      ['redirect_uri', redirectUri],
      ['scope', config.scopes.join(' ')],
      ['code_challenge', codeChallenge],
      ['code_challenge_method', 'S256'],
      ['state', randomBytes(16).toString('hex')],
    ]);

    const authUrl = `${config.authorizeUrl}?${params}`;

    this.pendingFlow = {
      config,
      codeVerifier,
      redirectUri,
      server,
      resolve: () => {},
      reject: () => {},
    };

    this.logger.info(`OAuth flow initiated for ${providerName}, listening on port ${port}`);
    return { authUrl };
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
    return new Promise((resolve) => {
      const server = createServer((req, res) => this.handleCallback(req, res));
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve({ port, server });
      });
    });
  }

  private async handleCallback(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.pendingFlow || !req.url?.startsWith('/callback')) {
      res.writeHead(404);
      res.end();
      return;
    }

    const url = new URL(req.url, `http://127.0.0.1`);
    const code = url.searchParams.get('code');
    const error = url.searchParams.get('error');
    const flow = this.pendingFlow;

    if (error || !code) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body><h1>Authentication failed</h1><p>You can close this window.</p></body></html>');
      flow.server.close();
      flow.reject(new Error(error || 'No authorization code received'));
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
    return {
      accessToken: data.access_token as string,
      refreshToken: data.refresh_token as string,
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
