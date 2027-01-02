import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';
import { type RawData, WebSocket, WebSocketServer } from 'ws';
import { isAllowedLocalHost, isAllowedLocalOrigin } from '@/server/shared/helpers/http/local-origin-policy';
import { type HandoffClientWsMessage, HandoffClientWsMessageSchema } from '@/shared/models/handoff.schema';
import { type HandoffServerEvent, HandoffSessionService } from '../../application/services/handoff-session.service';

const HANDOFF_WS_PATH = '/ws/handoff';
const HANDOFF_BOOTSTRAP_PATH = '/api/handoff/bootstrap';
const MAX_WS_PAYLOAD_BYTES = 16 * 1024 * 1024;
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1', 'localhost']);

function isLoopbackAddress(address: string | undefined): boolean {
  return Boolean(address && LOOPBACK_ADDRESSES.has(address.trim().toLowerCase()));
}

function tokensEqual(expected: string, candidate: string | null): boolean {
  if (!candidate) return false;
  const expectedBuf = Buffer.from(expected, 'utf8');
  const candidateBuf = Buffer.from(candidate, 'utf8');
  return expectedBuf.length === candidateBuf.length && timingSafeEqual(expectedBuf, candidateBuf);
}

function extractUpgradeToken(request: IncomingMessage): string | null {
  const headerToken = request.headers['x-lilka-handoff-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  try {
    return new URL(request.url || '/', 'http://127.0.0.1').searchParams.get('token');
  } catch {
    return null;
  }
}

function extractPathname(request: IncomingMessage): string {
  try {
    return new URL(request.url || '/', 'http://127.0.0.1').pathname;
  } catch {
    return '';
  }
}

function parseRawJson(raw: RawData): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8')) };
  } catch {
    return { ok: false };
  }
}

type WsMessageDispatcher = (service: HandoffSessionService, msg: HandoffClientWsMessage) => Promise<void> | void;

const CLIENT_MESSAGE_DISPATCHERS = new Map<HandoffClientWsMessage['type'], WsMessageDispatcher>([
  [
    'session.start',
    async (svc, msg) => {
      if (msg.type === 'session.start') await svc.start({ outputMode: msg.outputMode, activeApp: msg.activeApp ?? null });
    },
  ],
  ['session.stop', async (svc) => void (await svc.stop())],
  [
    'session.pause',
    (svc, msg) => {
      if (msg.type === 'session.pause') svc.pause(msg.reason);
    },
  ],
  ['session.resume', (svc) => void svc.resume()],
  [
    'session.set_output_mode',
    (svc, msg) => {
      if (msg.type === 'session.set_output_mode') svc.setOutputMode(msg.outputMode);
    },
  ],
  [
    'input.text',
    async (svc, msg) => {
      if (msg.type === 'input.text') {
        await svc.handleTextInput({
          text: msg.text,
          activeApp: msg.activeApp ?? null,
          frameJpegBase64: msg.frameJpegBase64,
          frameWidth: msg.frameWidth,
          frameHeight: msg.frameHeight,
          ocrBlocks: msg.ocrBlocks,
          inkMarks: msg.inkMarks,
        });
      }
    },
  ],
  [
    'input.audio_file',
    async (svc, msg) => {
      if (msg.type === 'input.audio_file') {
        await svc.handleAudioFile({
          audioPath: msg.audioPath,
          durationMs: msg.durationMs,
          activeApp: msg.activeApp ?? null,
          frameJpegBase64: msg.frameJpegBase64,
          frameWidth: msg.frameWidth,
          frameHeight: msg.frameHeight,
        });
      }
    },
  ],
  [
    'input.audio_chunk',
    (svc, msg) => {
      if (msg.type === 'input.audio_chunk') {
        svc.handleAudioChunk({ pcm16Base64: msg.pcm16Base64, sampleRate: msg.sampleRate, speechEnd: msg.speechEnd });
      }
    },
  ],
  [
    'screen.scene_changed',
    (svc, msg) => {
      if (msg.type === 'screen.scene_changed') {
        svc.handleSceneChanged({
          frameSeq: msg.frameSeq,
          sceneDiff: msg.sceneDiff,
          settledMs: msg.settledMs,
          frameJpegBase64: msg.frameJpegBase64,
          frameWidth: msg.frameWidth,
          frameHeight: msg.frameHeight,
          activeApp: msg.activeApp ?? null,
        });
      }
    },
  ],
  [
    'human.interrupt',
    (svc, msg) => {
      if (msg.type === 'human.interrupt') svc.handleHumanInterrupt(msg.source, msg.timestampMs);
    },
  ],
  [
    'confirm.decision',
    (svc, msg) => {
      if (msg.type === 'confirm.decision') svc.handleConfirmDecision(msg.confirmationId, msg.approved);
    },
  ],
]);

@Injectable()
export class HandoffWsController implements OnModuleInit, OnModuleDestroy {
  private readonly ephemeralToken = randomBytes(24).toString('hex');
  private readonly clients = new Set<WebSocket>();
  private wss: WebSocketServer | null = null;
  private httpServer: Server | null = null;
  private upgradeHandler: ((request: IncomingMessage, socket: Duplex, head: Buffer) => void) | null = null;
  private unsubscribeEvents: (() => void) | null = null;

  constructor(
    @Optional() @Inject(HttpAdapterHost) private readonly httpAdapterHost: HttpAdapterHost | undefined,
    @Inject(HandoffSessionService) private readonly sessionService: HandoffSessionService,
  ) {}

  getEphemeralToken(): string {
    return this.ephemeralToken;
  }

  onModuleInit(): void {
    const fastify = this.httpAdapterHost?.httpAdapter?.getInstance<FastifyInstance>();
    if (!fastify || typeof fastify.get !== 'function') return;

    this.registerBootstrapRoute(fastify);
    this.attachUpgradeServer(fastify.server);
  }

  async onModuleDestroy(): Promise<void> {
    this.unsubscribeEvents?.();
    this.unsubscribeEvents = null;
    this.detachUpgradeListener();
    this.terminateConnectedClients();
    await this.closeWebSocketServer();
  }

  private registerBootstrapRoute(fastify: FastifyInstance): void {
    fastify.get(HANDOFF_BOOTSTRAP_PATH, async (request, reply) => {
      const allowed = isAllowedLocalHost(request.headers.host) && isLoopbackAddress(request.socket?.remoteAddress ?? request.ip);
      if (!allowed) return reply.status(403).send({ error: 'FORBIDDEN_LOOPBACK_ONLY' });
      return reply.status(200).send({
        ok: true,
        wsPath: HANDOFF_WS_PATH,
        token: this.ephemeralToken,
        activeSession: this.sessionService.getActiveSessionSnapshot(),
      });
    });
  }

  private attachUpgradeServer(server: Server | undefined): void {
    if (!server || typeof server.on !== 'function') return;

    const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD_BYTES });
    this.wss = wss;
    this.httpServer = server;
    this.upgradeHandler = (request, socket, head) => this.handleUpgradeRequest(wss, request, socket, head);

    server.on('upgrade', this.upgradeHandler);
    this.unsubscribeEvents = this.sessionService.subscribe((event) => this.broadcast(event));
  }

  private handleUpgradeRequest(wss: WebSocketServer, request: IncomingMessage, socket: Duplex, head: Buffer): void {
    if (extractPathname(request) !== HANDOFF_WS_PATH) return;
    if (!this.isLoopbackUpgradeAllowed(request)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    if (!tokensEqual(this.ephemeralToken, extractUpgradeToken(request))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => this.handleConnection(ws));
  }

  private isLoopbackUpgradeAllowed(request: IncomingMessage): boolean {
    return isAllowedLocalHost(request.headers.host) && isAllowedLocalOrigin(request.headers.origin) && isLoopbackAddress(request.socket.remoteAddress);
  }

  private detachUpgradeListener(): void {
    if (!this.httpServer || !this.upgradeHandler) return;
    this.httpServer.off('upgrade', this.upgradeHandler);
    this.upgradeHandler = null;
    this.httpServer = null;
  }

  private terminateConnectedClients(): void {
    for (const client of this.clients) {
      try {
        client.terminate();
      } catch {
        // Ignore shutdown errors.
      }
    }
    this.clients.clear();
  }

  private async closeWebSocketServer(): Promise<void> {
    const wss = this.wss;
    this.wss = null;
    if (wss) await new Promise<void>((resolve) => wss.close(() => resolve()));
  }

  private handleConnection(ws: WebSocket): void {
    this.clients.add(ws);
    this.safeSend(ws, { type: 'connected', activeSession: this.sessionService.getActiveSessionSnapshot(), timestampMs: Date.now() });

    ws.on('message', (raw) => void this.handleClientMessage(ws, raw));
    ws.on('close', () => this.clients.delete(ws));
    ws.on('error', () => this.clients.delete(ws));
  }

  private async handleClientMessage(ws: WebSocket, raw: RawData): Promise<void> {
    const decoded = parseRawJson(raw);
    if (!decoded.ok) {
      this.safeSend(ws, { type: 'error', sessionId: null, message: 'Invalid JSON payload.' });
      return;
    }

    const validated = HandoffClientWsMessageSchema.safeParse(decoded.value);
    if (!validated.success) {
      this.sendValidationError(ws, validated.error.issues[0]?.message);
      return;
    }

    await this.dispatchValidatedMessage(ws, validated.data);
  }

  private sendValidationError(ws: WebSocket, issueMessage?: string): void {
    this.safeSend(ws, { type: 'error', sessionId: null, message: `Invalid Handoff WS message: ${issueMessage ?? 'schema mismatch'}` });
  }

  private async dispatchValidatedMessage(ws: WebSocket, message: HandoffClientWsMessage): Promise<void> {
    try {
      await CLIENT_MESSAGE_DISPATCHERS.get(message.type)?.(this.sessionService, message);
    } catch (error) {
      this.safeSend(ws, {
        type: 'error',
        sessionId: this.sessionService.getActiveSessionSnapshot()?.sessionId ?? null,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private broadcast(event: HandoffServerEvent): void {
    const serialized = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      try {
        client.send(serialized);
      } catch {
        // Ignore individual broken socket writes.
      }
    }
  }

  private safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore write failures on closing sockets.
    }
  }
}
