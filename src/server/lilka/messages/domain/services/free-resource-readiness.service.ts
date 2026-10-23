import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { admissionJournalFor } from './admission-journal';
import { admittedLanguageModel } from './execution-admission';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { generateText } from 'ai';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { AcpStreamPort } from '../contracts/acp-stream.port';

export type ResourceReadiness = {
  resourceId: string;
  kind: 'acp' | 'model';
  status: 'ready' | 'unavailable';
  checkedAt: number;
  quota: {
    status: 'unknown' | 'reported';
    remaining?: number | null;
    limit?: number | null;
    used?: number;
    freeRequestsRemaining?: number;
    freeRequestsLimit?: number;
    freeRequestsUsed?: number;
    requestsRemaining?: number;
    tokensRemaining?: number;
    requestsReset?: string;
    tokensReset?: string;
  };
  reason?: 'authentication' | 'quota' | 'model-unavailable' | 'connection';
};

/** Short lived, credential-sensitive observations. Handshakes alone never prove inference availability. */
@Injectable()
export class FreeResourceReadinessService {
  private readonly checks = new Map<string, { fingerprint: string; report: ResourceReadiness; selectedAt?: number }>();
  private readonly logger = new Logger(FreeResourceReadinessService.name);
  private stateFile?: string;
  private pendingSave = Promise.resolve();
  private readonly pending = new Map<string, Promise<ResourceReadiness>>();
  private static readonly TTL = 5 * 60_000;

  constructor(
    private readonly acp: AcpStreamPort,
    private readonly ai: AiPort,
    @Optional() @InjectDataSource() private readonly admissionDataSource?: DataSource,
  ) {}

  async onModuleInit(): Promise<void> {
    this.stateFile = join(resolveLilkaDataDirectory(), 'free-resource-readiness.json');
    try {
      const saved: unknown = JSON.parse(await readFile(this.stateFile, 'utf8'));
      if (!Array.isArray(saved)) return;
      for (const item of saved) {
        if (!item || typeof item !== 'object') continue;
        const { fingerprint, report, selectedAt } = item;
        if (typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint) || !report) continue;
        if (!['acp', 'model'].includes(report.kind) || typeof report.resourceId !== 'string') continue;
        if (!['ready', 'unavailable'].includes(report.status) || !Number.isFinite(report.checkedAt)) continue;
        if (Date.now() - report.checkedAt >= FreeResourceReadinessService.TTL && !Number.isFinite(selectedAt)) continue;
        this.checks.set(`${report.kind}:${report.resourceId}`, { fingerprint, report, selectedAt: Number.isFinite(selectedAt) ? selectedAt : undefined });
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.logger.warn('Could not restore free resource readiness; checking resources again.');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pendingSave;
  }

  private fingerprint(config: unknown): string {
    // Repository entities and connection parameters carry different metadata.
    // Only transport configuration may invalidate an ACP observation.
    let normalized = config;
    if (Array.isArray(config) && config.length === 3 && config[0]?.command) {
      const [provider, automatic, options] = config;
      normalized = [{ command: provider.command, args: provider.args ?? [], envData: provider.envData ?? {} }, automatic, options];
    }
    return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
  }

  private save(): void {
    const stateFile = this.stateFile;
    if (!stateFile) return;
    // Serialize atomic replacements. Persist classifications and credential hashes only.
    const snapshot = JSON.stringify([...this.checks.values()]);
    this.pendingSave = this.pendingSave
      .then(async () => {
        await mkdir(dirname(stateFile), { recursive: true });
        const temporary = `${stateFile}.${process.pid}.tmp`;
        await writeFile(temporary, snapshot, { mode: 0o600 });
        await rename(temporary, stateFile);
      })
      .catch(() => this.logger.warn('Could not save free resource readiness.'));
  }

  recordSuccess(kind: 'acp' | 'model', id: string, config: unknown): void {
    const key = `${kind}:${id}`;
    this.checks.set(key, {
      fingerprint: this.fingerprint(config),
      selectedAt: Date.now(),
      report: { resourceId: id, kind, status: 'ready', checkedAt: Date.now(), quota: this.checks.get(key)?.report.quota ?? { status: 'unknown' } },
    });
    this.save();
  }

  reports(): ResourceReadiness[] {
    return [...this.checks.values()].map(({ report }) => report).filter((report) => Date.now() - report.checkedAt < FreeResourceReadinessService.TTL);
  }

  priority(kind: 'acp' | 'model', id: string, config?: unknown): number {
    const observation = this.checks.get(`${kind}:${id}`);
    if (config !== undefined && observation?.fingerprint !== this.fingerprint(config)) return 1;
    const report = observation?.report;
    if (report?.status !== 'ready') return 1;
    if (observation?.selectedAt) return -observation.selectedAt;
    return Date.now() - report.checkedAt < FreeResourceReadinessService.TTL ? 0 : 1;
  }

  available(kind: 'acp' | 'model', id: string, config?: unknown): boolean {
    const observation = this.checks.get(`${kind}:${id}`);
    if (config !== undefined && observation?.fingerprint !== this.fingerprint(config)) return true;
    const cached = observation?.report;
    return !cached || Date.now() - cached.checkedAt >= FreeResourceReadinessService.TTL || cached.status === 'ready';
  }

  async checkAcp(agent: AgentEntity, provider: { id?: string; command: string; args?: string[]; envData?: Record<string, string> }): Promise<void> {
    const id = provider.id ?? provider.command;
    const report = await this.check('acp', id, [provider, agent.lilkaFreeRouting, agent.acpOptions], async () => {
      const workspaceCwd = await mkdtemp(join(tmpdir(), 'lilka-acp-probe-'));
      try {
        // A disposable session keeps the probe out of the conversation; no client tools or permissions are granted.
        const stream = this.acp.generateStream({
          agent: { ...agent, systemPrompt: '', toolCallPermissions: [], knowledgeLabIds: [] },
          nativePermissionPolicy: 'deny',
          readinessProbe: true,
          acpCommand: provider.command,
          acpArgs: provider.args?.length ? JSON.stringify(provider.args) : null,
          acpEnv: provider.envData ? JSON.stringify(provider.envData) : null,
          workspaceCwd,
          history: [],
          userPrompt: 'Connection test. Reply only OK. Do not inspect files or run commands.',
          skills: [],
          permittedMcps: [],
          autoApprove: false,
          abortSignal: AbortSignal.timeout(20_000),
        });
        let responded = false;
        for (;;) {
          const next = await stream.next();
          if (next.done) break;
          if (next.value.type === 'text-delta' && next.value.text.trim()) responded = true;
        }
        if (!responded) throw new Error('Model returned no response');
        return { status: 'unknown' as const };
      } finally {
        await rm(workspaceCwd, { recursive: true, force: true });
      }
    });
    if (report.status !== 'ready') {
      const guidance =
        report.reason === 'model-unavailable'
          ? 'O modelo gratuito não está disponível por este ACP. Escolha outro recurso ou configure um modelo compatível no provedor.'
          : report.reason === 'authentication'
            ? 'Autentique o provedor para continuar.'
            : report.reason === 'quota'
              ? 'Aguarde a renovação da cota ou escolha outro recurso.'
              : 'Confira a conexão e a instalação do ACP.';
      throw new Error(`ACP indisponível (${report.reason}); ${guidance}`);
    }
  }

  async checkModel(model: ModelEntity): Promise<ResourceReadiness> {
    const quota: ResourceReadiness['quota'] = { status: 'unknown' };
    return this.check(
      'model',
      model.id,
      [model.name, model.provider],
      async () => {
        const provider = model.provider;
        // The key endpoint reports actual remaining spend, not an inferred free-request allowance.
        if (provider.name === 'openrouter' && new URL(provider.baseUrl).hostname === 'openrouter.ai') {
          const response = await fetch('https://openrouter.ai/api/v1/key', {
            headers: { Authorization: `Bearer ${provider.apiKey}` },
            signal: AbortSignal.timeout(5_000),
          });
          if (response.ok) {
            const { data } = (await response.json()) as {
              data?: {
                limit_remaining?: number | null;
                limit?: number | null;
                usage?: number;
                free_model_daily_requests?: { remaining: number; limit: number; used: number };
              };
            };
            if (data)
              Object.assign(quota, {
                status: 'reported',
                remaining: data.limit_remaining ?? null,
                limit: data.limit ?? null,
                used: data.usage,
                freeRequestsRemaining: data.free_model_daily_requests?.remaining,
                freeRequestsLimit: data.free_model_daily_requests?.limit,
                freeRequestsUsed: data.free_model_daily_requests?.used,
              });
            if (data?.free_model_daily_requests?.remaining === 0) throw new Error('Free quota exhausted');
          }
        }
        const instance = await this.ai.getModelInstanceAsync({
          name: model.name,
          provider: {
            name: provider.name,
            apiKey: provider.apiKey ?? '',
            baseUrl: provider.baseUrl,
            authFields: provider.authFields ?? [],
          },
        });
        const result = await generateText({
          model: admittedLanguageModel(instance as object, {
            team: `readiness:${model.id}`,
            provider: provider.id ?? model.id,
            journal: admissionJournalFor(this.admissionDataSource),
          }) as typeof instance,
          prompt: 'Reply only OK.',
          maxOutputTokens: 128,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(15_000),
        });
        const headers = result.response.headers;
        const requests = headers?.['x-ratelimit-remaining-requests'];
        const tokens = headers?.['x-ratelimit-remaining-tokens'];
        if (requests !== undefined || tokens !== undefined) {
          quota.status = 'reported';
          if (requests !== undefined && Number.isFinite(Number(requests))) quota.requestsRemaining = Number(requests);
          if (tokens !== undefined && Number.isFinite(Number(tokens))) quota.tokensRemaining = Number(tokens);
          quota.requestsReset = headers?.['x-ratelimit-reset-requests'];
          quota.tokensReset = headers?.['x-ratelimit-reset-tokens'];
        }
        if (!result.text.trim()) throw new Error('Model returned no response');
        return quota;
      },
      quota,
    );
  }

  recordFailure(kind: 'acp' | 'model', id: string, config: unknown, error: unknown): void {
    const message = String(error).toLowerCase();
    const reason = /429|402|quota|credit|rate.limit|balance|payment method|billing/.test(message)
      ? 'quota'
      : /401|403|auth/.test(message)
        ? 'authentication'
        : /404|model.*unavailable|deprecated|free.tier|free option|gratuita/.test(message)
          ? 'model-unavailable'
          : 'connection';
    const key = `${kind}:${id}`;
    this.checks.set(key, {
      fingerprint: this.fingerprint(config),
      report: {
        resourceId: id,
        kind,
        status: 'unavailable',
        checkedAt: Date.now(),
        reason,
        quota: this.checks.get(key)?.report.quota ?? { status: 'unknown' },
      },
    });
    this.save();
  }

  /** Audit one working free model per connected provider, with two requests in flight at most. */
  async auditModels(models: ModelEntity[]): Promise<void> {
    const grouped = new Map<string, ModelEntity[]>();
    for (const model of models) {
      const key = model.provider?.id ?? '';
      grouped.set(key, [...(grouped.get(key) ?? []), model]);
    }
    const groups = [...grouped.values()];
    let index = 0;
    await Promise.all(
      [0, 1].map(async () => {
        while (index < groups.length) {
          const candidates = groups[index++];
          for (const model of candidates
            .toSorted((a, b) => Number(b.name === 'openrouter/free') - Number(a.name === 'openrouter/free') || a.name.localeCompare(b.name))
            .slice(0, 3)) {
            const report = await this.checkModel(model);
            if (report.status === 'ready' || report.reason === 'authentication' || report.reason === 'quota') break;
          }
        }
      }),
    );
  }

  private async check(
    kind: 'acp' | 'model',
    id: string,
    config: unknown,
    probe: () => Promise<ResourceReadiness['quota']>,
    observedQuota: ResourceReadiness['quota'] = { status: 'unknown' },
  ): Promise<ResourceReadiness> {
    const key = `${kind}:${id}`;
    const fingerprint = this.fingerprint(config);
    const cached = this.checks.get(key);
    if (cached?.fingerprint === fingerprint && Date.now() - cached.report.checkedAt < FreeResourceReadinessService.TTL) return cached.report;
    const pendingKey = `${key}:${fingerprint}`;
    const existing = this.pending.get(pendingKey);
    if (existing) return existing;
    const run = (async (): Promise<ResourceReadiness> => {
      let report: ResourceReadiness;
      try {
        report = { resourceId: id, kind, status: 'ready', checkedAt: Date.now(), quota: await probe() };
      } catch (error) {
        const message = String(error).toLowerCase();
        // Retain classifications only: vendor errors can contain credentials or prompt content.
        const reason = /401|403|auth|login/.test(message)
          ? 'authentication'
          : /429|402|quota|credit|rate.limit|balance|payment method|billing/.test(message)
            ? 'quota'
            : /404|model|free option|gratuita|free[ -]?tier.*(?:only|within|restricted)/.test(message)
              ? 'model-unavailable'
              : 'connection';
        report = { resourceId: id, kind, status: 'unavailable', checkedAt: Date.now(), quota: observedQuota, reason };
      }
      // A real execution or a credential change can finish while the probe is in flight.
      // Do not let that older observation overwrite the execution's routing decision.
      const current = this.checks.get(key);
      if (current && current !== cached) return current.fingerprint === fingerprint ? current.report : report;
      this.checks.set(key, {
        fingerprint,
        report,
        selectedAt: report.status === 'ready' && cached?.fingerprint === fingerprint ? cached?.selectedAt : undefined,
      });
      this.save();
      return report;
    })().finally(() => this.pending.delete(pendingKey));
    this.pending.set(pendingKey, run);
    return run;
  }
}
