import { Injectable, Optional } from '@nestjs/common';
import type { DotAgentsAudioClient, DotAgentsDecisionsClient, DotAgentsEmbeddingsClient } from '@/shared/dotagents-sdk';
import type { HandoffPieceId, HandoffPiecePreflightStatus } from '@/shared/models/handoff.schema';
import type {
  HandoffCapabilityVector,
  HandoffResolvedClients,
  ResolvedGlobalDecisionsClient,
  ResolvedGlobalLiveClient,
  ResolvedGlobalTextClient,
} from '../../domain/contracts/handoff-cognition.port';

export interface HandoffPreflightCandidates {
  readonly decisions: ResolvedGlobalDecisionsClient | null;
  readonly decisionsFallbackClient?: DotAgentsDecisionsClient | null;
  readonly live: ResolvedGlobalLiveClient | null;
  readonly llmPrimary: ResolvedGlobalTextClient | null;
  readonly llmFallbacks: readonly ResolvedGlobalTextClient[];
  readonly imagePrimary: ResolvedGlobalTextClient | null;
  readonly imageFallbacks: readonly ResolvedGlobalTextClient[];
  readonly voiceStt: boolean;
  readonly voiceTtsClient: DotAgentsAudioClient | null;
  readonly embeddingsClient: DotAgentsEmbeddingsClient | null;
}

export interface HandoffPreflightResult {
  readonly vector: HandoffCapabilityVector;
  readonly clients: HandoffResolvedClients;
  readonly fallbackClients: {
    llm: ResolvedGlobalTextClient[];
    image: ResolvedGlobalTextClient[];
  };
  readonly preflight: HandoffPiecePreflightStatus[];
  readonly warnings: string[];
}

interface ProbeOutcome {
  readonly available: boolean;
  readonly latencyMs: number;
  readonly reason: string | null;
}

interface CachedProbe {
  readonly outcome: ProbeOutcome;
  readonly expiresAt: number;
}

const PREFLIGHT_TIMEOUT_MS = 2_500;
const PREFLIGHT_CACHE_TTL_MS = 15_000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const CLOUD_SDK_PROVIDERS = new Set(['anthropic', 'google', 'google-vertex', 'bedrock', 'azure']);

function isLoopbackUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    return LOOPBACK_HOSTS.has(new URL(rawUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isPlaceholderKey(apiKey: string | null | undefined): boolean {
  const trimmed = apiKey?.trim() ?? '';
  if (!trimmed) return false;
  return /^(e2e-|test-|sk-test|placeholder|changeme|dummy)/i.test(trimmed);
}

function buildAuthHeaders(entry: { apiKey?: string | null; authHeaderEntries?: ReadonlyArray<readonly [string, string]> }): Record<string, string> {
  const headers: Record<string, string> = {};
  const key = entry.apiKey?.trim();
  if (key && key !== 'local') {
    headers.Authorization = `Bearer ${key}`;
  }
  for (const [name, value] of entry.authHeaderEntries ?? []) {
    headers[name] = value;
  }
  return headers;
}

function extractCompactErrorReason(status: number, bodyText: string): string {
  const cleaned = bodyText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return `HTTP ${status}`;
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const err = parsed.error;
    const msg =
      typeof err === 'string'
        ? err
        : err && typeof err === 'object' && typeof (err as Record<string, unknown>).message === 'string'
          ? String((err as Record<string, unknown>).message)
          : typeof parsed.detail === 'string'
            ? parsed.detail
            : typeof parsed.message === 'string'
              ? parsed.message
              : '';
    if (msg) return `HTTP ${status}: ${msg.slice(0, 90)}`;
  } catch {
    // Plain text response body
  }
  return `HTTP ${status}: ${cleaned.slice(0, 90)}`;
}

function formatModelLabel(entry: { providerName: string; modelName: string }): string {
  return `${entry.providerName}/${entry.modelName}`;
}

@Injectable()
export class HandoffModelPreflightService {
  private readonly cache = new Map<string, CachedProbe>();
  private readonly fetchImpl: typeof fetch;

  constructor(@Optional() fetchImpl?: typeof fetch) {
    this.fetchImpl = fetchImpl ?? fetch;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async validateAndSelect(candidates: HandoffPreflightCandidates, options?: { useCache?: boolean; signal?: AbortSignal }): Promise<HandoffPreflightResult> {
    const useCache = options?.useCache === true;
    const signal = options?.signal;

    const [decisionsRes, liveRes, llmRes, imageRes] = await Promise.all([
      this.validateDecisions(candidates.decisions, candidates.decisionsFallbackClient ?? null, useCache, signal),
      this.validateLive(candidates.live, useCache, signal),
      this.validateTextChain('llm', candidates.llmPrimary, candidates.llmFallbacks, useCache, signal),
      this.validateTextChain('image', candidates.imagePrimary, candidates.imageFallbacks, useCache, signal),
    ]);

    const preflight: HandoffPiecePreflightStatus[] = [
      decisionsRes.status,
      llmRes.status,
      imageRes.status,
      liveRes.status,
      {
        piece: 'voiceStt',
        available: candidates.voiceStt,
        modelLabel: candidates.voiceStt ? 'transcription' : null,
        latencyMs: 0,
        reason: candidates.voiceStt ? null : 'STT não configurado',
      },
      {
        piece: 'voiceTts',
        available: Boolean(candidates.voiceTtsClient),
        modelLabel: candidates.voiceTtsClient ? 'tts' : null,
        latencyMs: 0,
        reason: null,
      },
    ];

    const warnings = [...decisionsRes.warnings, ...llmRes.warnings, ...imageRes.warnings, ...liveRes.warnings];

    return {
      vector: {
        decisions: Boolean(decisionsRes.client),
        llm: Boolean(llmRes.activeClient),
        image: Boolean(imageRes.activeClient),
        live: Boolean(liveRes.client),
        liveProtocol: liveRes.client?.realtimeProtocol ?? null,
        voiceStt: candidates.voiceStt,
        voiceTts: Boolean(candidates.voiceTtsClient),
      },
      clients: {
        decisions: decisionsRes.client,
        llm: llmRes.activeClient,
        image: imageRes.activeClient,
        live: liveRes.client,
        audio: candidates.voiceTtsClient,
        embeddings: candidates.embeddingsClient,
      },
      fallbackClients: {
        llm: llmRes.remainingFallbacks,
        image: imageRes.remainingFallbacks,
      },
      preflight,
      warnings,
    };
  }

  private async validateDecisions(
    descriptor: ResolvedGlobalDecisionsClient | null,
    fallbackMockClient: DotAgentsDecisionsClient | null,
    useCache: boolean,
    signal?: AbortSignal,
  ): Promise<{ client: DotAgentsDecisionsClient | null; status: HandoffPiecePreflightStatus; warnings: string[] }> {
    if (!descriptor) {
      if (fallbackMockClient) {
        return {
          client: fallbackMockClient,
          status: { piece: 'decisions', available: true, modelLabel: 'decisions', latencyMs: 0, reason: null },
          warnings: [],
        };
      }
      return {
        client: null,
        status: { piece: 'decisions', available: false, modelLabel: null, latencyMs: 0, reason: 'Não configurado' },
        warnings: [],
      };
    }

    const label = formatModelLabel(descriptor);
    const cacheKey = `decisions:${descriptor.endpoint}:${descriptor.modelName}`;
    const outcome = await this.probeWithCache(cacheKey, useCache, () => this.probeDecisionsEndpoint(descriptor, signal));

    if (outcome.available) {
      return {
        client: descriptor.client,
        status: { piece: 'decisions', available: true, modelLabel: label, latencyMs: outcome.latencyMs, reason: null },
        warnings: [],
      };
    }

    const warning = `Decisions (${label}) indisponível: ${outcome.reason ?? 'sem resposta'}`;
    return {
      client: null,
      status: { piece: 'decisions', available: false, modelLabel: label, latencyMs: outcome.latencyMs, reason: outcome.reason },
      warnings: [warning],
    };
  }

  private async validateLive(
    live: ResolvedGlobalLiveClient | null,
    useCache: boolean,
    signal?: AbortSignal,
  ): Promise<{ client: ResolvedGlobalLiveClient | null; status: HandoffPiecePreflightStatus; warnings: string[] }> {
    if (!live) {
      return {
        client: null,
        status: { piece: 'live', available: false, modelLabel: null, latencyMs: 0, reason: null },
        warnings: [],
      };
    }

    const label = formatModelLabel(live);
    if (!live.baseUrl) {
      return {
        client: live,
        status: { piece: 'live', available: true, modelLabel: label, latencyMs: 0, reason: null },
        warnings: [],
      };
    }

    const cacheKey = `live:${live.baseUrl}:${live.modelName}`;
    const outcome = await this.probeWithCache(cacheKey, useCache, () => this.probeLiveEndpoint(live, signal));
    if (outcome.available) {
      return {
        client: live,
        status: { piece: 'live', available: true, modelLabel: label, latencyMs: outcome.latencyMs, reason: null },
        warnings: [],
      };
    }

    const warning = `Live (${label}) indisponível: ${outcome.reason ?? 'sem resposta'}`;
    return {
      client: null,
      status: { piece: 'live', available: false, modelLabel: label, latencyMs: outcome.latencyMs, reason: outcome.reason },
      warnings: [warning],
    };
  }

  private async validateTextChain(
    piece: Extract<HandoffPieceId, 'llm' | 'image'>,
    primary: ResolvedGlobalTextClient | null,
    fallbacks: readonly ResolvedGlobalTextClient[],
    useCache: boolean,
    signal?: AbortSignal,
  ): Promise<{
    activeClient: ResolvedGlobalTextClient['client'] | null;
    remainingFallbacks: ResolvedGlobalTextClient[];
    status: HandoffPiecePreflightStatus;
    warnings: string[];
  }> {
    const ordered: ResolvedGlobalTextClient[] = primary ? [primary, ...fallbacks] : [...fallbacks];
    if (ordered.length === 0) {
      return {
        activeClient: null,
        remainingFallbacks: [],
        status: { piece, available: false, modelLabel: null, latencyMs: 0, reason: 'Não configurado' },
        warnings: [],
      };
    }

    const warnings: string[] = [];
    for (let i = 0; i < ordered.length; i += 1) {
      const candidate = ordered[i];
      if (!candidate) continue;
      const label = formatModelLabel(candidate);

      if (!candidate.baseUrl) {
        return {
          activeClient: candidate.client,
          remainingFallbacks: ordered.slice(i + 1),
          status: { piece, available: true, modelLabel: label, latencyMs: 0, reason: null },
          warnings,
        };
      }

      const cacheKey = `${piece}:${candidate.baseUrl}:${candidate.modelName}`;
      const outcome = await this.probeWithCache(cacheKey, useCache, () => this.probeTextCandidate(candidate, signal));
      if (outcome.available) {
        return {
          activeClient: candidate.client,
          remainingFallbacks: ordered.slice(i + 1),
          status: { piece, available: true, modelLabel: label, latencyMs: outcome.latencyMs, reason: null },
          warnings,
        };
      }
      warnings.push(`${piece.toUpperCase()} (${label}) indisponível: ${outcome.reason ?? 'falha no preflight'}`);
    }

    const last = ordered[0];
    return {
      activeClient: null,
      remainingFallbacks: [],
      status: {
        piece,
        available: false,
        modelLabel: last ? formatModelLabel(last) : null,
        latencyMs: 0,
        reason: warnings[0] ?? 'Nenhum modelo disponível',
      },
      warnings,
    };
  }

  private async probeWithCache(key: string, useCache: boolean, runner: () => Promise<ProbeOutcome>): Promise<ProbeOutcome> {
    if (useCache) {
      const hit = this.cache.get(key);
      if (hit && hit.expiresAt > Date.now()) return hit.outcome;
    }
    const outcome = await runner();
    this.cache.set(key, { outcome, expiresAt: Date.now() + PREFLIGHT_CACHE_TTL_MS });
    return outcome;
  }

  private async probeDecisionsEndpoint(descriptor: ResolvedGlobalDecisionsClient, signal?: AbortSignal): Promise<ProbeOutcome> {
    const started = Date.now();
    const loopback = isLoopbackUrl(descriptor.endpoint);

    if (!loopback && isPlaceholderKey(descriptor.apiKey)) {
      return { available: false, latencyMs: Date.now() - started, reason: 'Chave de API inválida/teste' };
    }

    const callSignal = this.buildTimeoutSignal(signal);
    if (loopback) {
      try {
        const origin = new URL(descriptor.endpoint).origin;
        const health = await this.fetchImpl(`${origin}/health`, { method: 'GET', signal: callSignal });
        if (health.ok) {
          return { available: true, latencyMs: Date.now() - started, reason: null };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/unable to connect|econnrefused|fetch failed|abort|timeout/i.test(msg)) {
          return { available: false, latencyMs: Date.now() - started, reason: `Servidor local offline (${new URL(descriptor.endpoint).host})` };
        }
      }
    }

    try {
      const headers = buildAuthHeaders({ apiKey: descriptor.apiKey });
      headers['Content-Type'] = 'application/json';
      const resp = await this.fetchImpl(descriptor.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: descriptor.modelName,
          state: 'ping',
          questions: {
            ok: {
              type: 'noul',
              instructions: 'Is the service responding?',
              criteria: { true: 'yes', false: 'no' },
            },
          },
        }),
        signal: callSignal,
      });
      if (resp.ok) return { available: true, latencyMs: Date.now() - started, reason: null };
      return { available: false, latencyMs: Date.now() - started, reason: extractCompactErrorReason(resp.status, await resp.text().catch(() => '')) };
    } catch (err) {
      return { available: false, latencyMs: Date.now() - started, reason: err instanceof Error ? err.message : String(err) };
    }
  }

  private async probeTextCandidate(candidate: ResolvedGlobalTextClient, signal?: AbortSignal): Promise<ProbeOutcome> {
    const started = Date.now();
    const baseUrl = candidate.baseUrl?.replace(/\/+$/, '') ?? '';
    if (!baseUrl) return { available: false, latencyMs: 0, reason: 'Base URL ausente' };

    const providerLower = candidate.providerName.toLowerCase();
    if (!isLoopbackUrl(baseUrl) && isPlaceholderKey(candidate.apiKey)) {
      return { available: false, latencyMs: Date.now() - started, reason: 'Chave de API inválida/teste' };
    }

    if (CLOUD_SDK_PROVIDERS.has(providerLower)) {
      const hasAuth = Boolean(candidate.apiKey?.trim() || (candidate.authHeaderEntries?.length ?? 0) > 0);
      return {
        available: hasAuth,
        latencyMs: Date.now() - started,
        reason: hasAuth ? null : 'Credencial ausente',
      };
    }

    const callSignal = this.buildTimeoutSignal(signal);
    const headers = buildAuthHeaders(candidate);

    if (isLoopbackUrl(baseUrl)) {
      try {
        const resp = await this.fetchImpl(`${baseUrl}/models`, { method: 'GET', headers, signal: callSignal });
        if (resp.ok) return { available: true, latencyMs: Date.now() - started, reason: null };
        return { available: false, latencyMs: Date.now() - started, reason: extractCompactErrorReason(resp.status, await resp.text().catch(() => '')) };
      } catch {
        return { available: false, latencyMs: Date.now() - started, reason: `Servidor local offline (${new URL(baseUrl).host})` };
      }
    }

    try {
      const resp = await this.fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: candidate.modelName,
          messages: [{ role: 'user', content: 'ok' }],
          max_tokens: 1,
        }),
        signal: callSignal,
      });
      if (resp.ok) return { available: true, latencyMs: Date.now() - started, reason: null };
      return { available: false, latencyMs: Date.now() - started, reason: extractCompactErrorReason(resp.status, await resp.text().catch(() => '')) };
    } catch (err) {
      return { available: false, latencyMs: Date.now() - started, reason: err instanceof Error ? err.message : String(err) };
    }
  }

  private async probeLiveEndpoint(live: ResolvedGlobalLiveClient, signal?: AbortSignal): Promise<ProbeOutcome> {
    const started = Date.now();
    const baseUrl = live.baseUrl?.replace(/\/+$/, '') ?? '';
    if (!baseUrl) return { available: true, latencyMs: 0, reason: null };

    if (isLoopbackUrl(baseUrl)) {
      const callSignal = this.buildTimeoutSignal(signal);
      try {
        const resp = await this.fetchImpl(`${baseUrl}/models`, { method: 'GET', headers: buildAuthHeaders(live), signal: callSignal });
        if (resp.ok) return { available: true, latencyMs: Date.now() - started, reason: null };
        return { available: false, latencyMs: Date.now() - started, reason: `HTTP ${resp.status}` };
      } catch {
        return { available: false, latencyMs: Date.now() - started, reason: `Servidor local offline (${new URL(baseUrl).host})` };
      }
    }

    const hasValidKey = Boolean(live.apiKey?.trim() && !isPlaceholderKey(live.apiKey));
    return {
      available: hasValidKey,
      latencyMs: Date.now() - started,
      reason: hasValidKey ? null : 'Credencial de API ausente ou inválida',
    };
  }

  private buildTimeoutSignal(parent?: AbortSignal): AbortSignal {
    const timeout = AbortSignal.timeout(PREFLIGHT_TIMEOUT_MS);
    return parent ? AbortSignal.any([parent, timeout]) : timeout;
  }
}
