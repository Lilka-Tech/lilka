import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { configuredOwnedLoopbackPort, listenOwnedLoopback } from '@/shared/helpers/owned-loopback-endpoints';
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
  result: Promise<OAuthTokens>;
  abort: AbortController;
  timeout: ReturnType<typeof setTimeout>;
  claimed: boolean;
  settled: boolean;
  resolve: (tokens: OAuthTokens) => void;
  reject: (err: Error) => void;
};

@Injectable()
export class OAuthFlowService implements OnModuleDestroy {
  onModuleDestroy(): void {
    this.cancelFlow();
  }
  private pendingFlow: PendingFlow | null = null;
  private generation = 0;

  constructor(
    @InjectPinoLogger(OAuthFlowService.name)
    private readonly logger: PinoLogger,
  ) {}

  async initiateFlow(providerName: string): Promise<{ authUrl: string | null; externalBrowserOpened: boolean }> {
    const config = getOAuthConfig(providerName);
    if (!config) throw new Error(`No OAuth config for provider: ${providerName}`);
    if (config.strategy !== 'authorization_code_pkce') throw new Error(`OAuth strategy ${config.strategy} does not use the authorization-code flow.`);

    this.cancelFlow();
    const generation = this.generation;

    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');

    const { port, server } = await this.startLoopbackServer();
    if (generation !== this.generation) {
      server.close();
      throw new Error('OAuth flow was superseded');
    }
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

    let resolve!: (tokens: OAuthTokens) => void;
    let reject!: (error: Error) => void;
    const result = new Promise<OAuthTokens>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    // A callback or cancellation can precede the completion RPC.
    void result.catch(() => undefined);
    const flow: PendingFlow = {
      config,
      codeVerifier,
      state,
      redirectUri,
      server,
      result,
      abort: new AbortController(),
      claimed: false,
      settled: false,
      resolve,
      reject,
      timeout: setTimeout(() => {
        if (this.pendingFlow === flow) this.finish(flow, new Error('OAuth flow timed out (5 minutes)'));
      }, 5 * 60_000),
    };
    flow.timeout.unref();
    this.pendingFlow = flow;

    this.logger.info(`OAuth flow initiated for ${providerName}, listening on port ${port}`);
    return { authUrl, externalBrowserOpened: false };
  }

  async waitForCallback(providerName?: string): Promise<OAuthTokens> {
    const flow = this.pendingFlow;
    if (!flow) throw new Error('No pending OAuth flow');
    if (providerName && getOAuthConfig(providerName)?.name !== flow.config.name) throw new Error('OAuth callback provider mismatch');
    try {
      return await flow.result;
    } finally {
      this.clearPendingFlow(flow);
    }
  }

  cancelFlow(providerName?: string): void {
    this.generation += 1;
    const flow = this.pendingFlow;
    if (!flow) return;
    if (providerName && getOAuthConfig(providerName)?.name !== flow.config.name) throw new Error('OAuth callback provider mismatch');
    this.finish(flow, new Error('OAuth flow cancelled'));
    this.clearPendingFlow(flow);
  }

  private finish(flow: PendingFlow, error?: Error, tokens?: OAuthTokens): void {
    if (flow.settled) return;
    flow.settled = true;
    clearTimeout(flow.timeout);
    flow.abort.abort();
    flow.server.close();
    if (error) flow.reject(error);
    else {
      flow.resolve(tokens!);
      // The browser may finish before the renderer completion RPC, or never return.
      flow.timeout = setTimeout(() => this.clearPendingFlow(flow), 5 * 60_000);
      flow.timeout.unref();
    }
  }

  private async startLoopbackServer(): Promise<{ port: number; server: Server }> {
    const ownedPort = configuredOwnedLoopbackPort('oauth');
    for (const port of ownedPort === undefined ? CALLBACK_PORTS : [ownedPort]) {
      try {
        const server = await this.listenOnPort(port, ownedPort !== undefined);
        return { port, server };
      } catch (err) {
        if (ownedPort !== undefined) throw err;
        this.logger.warn(`OAuth callback port ${port} unavailable: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    throw new Error(`OAuth callback ports unavailable: ${CALLBACK_PORTS.join(', ')}`);
  }

  private async listenOnPort(port: number, owned = false): Promise<Server> {
    if (owned) {
      const server = createServer((req, res) => this.handleCallback(req, res));
      await listenOwnedLoopback(server, 'oauth');
      return server;
    }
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
    res.setHeader('Connection', 'close');
    const url = new URL(req.url ?? '/', 'http://localhost');
    const flow = this.pendingFlow;
    if (!flow || req.method !== 'GET' || url.pathname !== CALLBACK_PATH) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (flow.claimed || flow.settled) {
      res.writeHead(409);
      res.end('OAuth callback already consumed');
      return;
    }
    const state = url.searchParams.get('state');
    if (state !== flow.state || url.searchParams.getAll('state').length !== 1) {
      // An unrelated local request must not cancel the valid flow.
      res.writeHead(400);
      res.end('Invalid OAuth state received');
      return;
    }
    const code = url.searchParams.get('code');
    const error = url.searchParams.get('error');
    flow.claimed = true;
    if (error || !code || url.searchParams.getAll('code').length !== 1) {
      res.writeHead(400);
      res.end('Authentication failed');
      this.finish(flow, new Error(error ? 'OAuth authorization rejected' : 'No authorization code received'));
      return;
    }
    try {
      const tokens = await this.exchangeCodeForTokens(flow, code);
      if (flow.settled || this.pendingFlow !== flow) {
        res.writeHead(409);
        res.end('OAuth flow no longer active');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body><h1>Authorization received</h1><p>Return to Lilka to validate and finish connecting the account.</p></body></html>');
      this.finish(flow, undefined, tokens);
    } catch {
      res.writeHead(400);
      res.end('Token exchange failed. Please try again.');
      this.finish(flow, new Error('OAuth token exchange failed'));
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
      signal: AbortSignal.any([flow.abort.signal, AbortSignal.timeout(15_000)]),
    });

    if (!response.ok) {
      throw new Error(`Token exchange failed (${response.status})`);
    }

    const data = (await response.json()) as Record<string, unknown>;
    if (typeof data.access_token !== 'string' || !data.access_token) {
      throw new Error('Token exchange response did not include an access token');
    }
    if (typeof data.refresh_token !== 'string' || !data.refresh_token) {
      throw new Error('Token exchange response did not include a refresh token');
    }
    if (data.expires_in !== undefined && (typeof data.expires_in !== 'number' || !Number.isFinite(data.expires_in) || data.expires_in <= 0))
      throw new Error('Invalid token expiry');
    if (data.id_token !== undefined && typeof data.id_token !== 'string') throw new Error('Invalid identity token');
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in as number | undefined,
      idToken: data.id_token as string | undefined,
    };
  }

  private clearPendingFlow(flow: PendingFlow): void {
    clearTimeout(flow.timeout);
    if (this.pendingFlow === flow) {
      this.pendingFlow = null;
    }
  }
}
