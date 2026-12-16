import 'reflect-metadata';
import { describe, expect, it, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BadRequestException, HttpException } from '@nestjs/common';
import { initTRPC } from '@trpc/server';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import pino from 'pino';
import { CurationAuthoritySchema, HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { assertHistoryCurationEnvelopeUnchanged as check } from '@/server/lilka/memories/domain/services/history-diagnostic-write-guard';
import { attributeCurrentHistoryProject, verifiedHistoryFolder } from '@/server/lilka/memories/domain/services/history-folder-attribution';
import { attributeHistoryProject, captureAllowed, curationBatchKey, historyProcessingRoutes } from '@/server/lilka/memories/domain/services/history-policy';
import { HistoryStorageBusyError, HistoryStorageCapacityError } from '@/server/lilka/memories/domain/services/history-private-storage.service';
import { HistoryRetentionService } from '@/server/lilka/memories/domain/services/history-retention.service';
import { HistoryOverviewSchema, HistoryStorageInputSchema, HistoryStorageUsageSchema } from '@/server/lilka/memories/inbound/dtos/history.dto';
import { HistoryDeletionResponseSchema } from '@/server/lilka/memories/inbound/dtos/history-deletion.dto';
import { HistoryCaptureController } from '@/server/lilka/memories/inbound/history-capture.controller';
import { HistoryRouter } from '@/server/lilka/memories/inbound/routers/history.router';
import { HistoryDeletionRouter, publicHistoryDeletion } from '@/server/lilka/memories/inbound/routers/history-deletion.router';
import { TaskRepositoryAdapter } from '@/server/lilka/tasks/outbound/adapters/task.repository.adapter';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { isCurrentHistoryDocumentPath, resolveHistoryDocumentPath } from '@/server/shared/helpers/history-document-path';
import { localHttpLogRedaction } from '@/server/shared/helpers/local-http-log-redaction';
import { publicRpcErrorData } from '@/server/shared/helpers/public-rpc-error-data';

describe('history-activation-model', () => {
  it('updates an enabled capture budget without treating it as a new activation', async () => {
    const configure = mock(async () => {});
    const validateAgency = mock(async () => {
      throw new Error('Unexpected activation');
    });
    const sync = mock(async () => {});
    const history = { setting: async () => ({ policy: { enabled: true }, chroniclesEnabled: true, rules: [] }), configure };
    const router = new HistoryRouter(history as any, { validateAgency } as any, { sync } as any, {} as any);
    router.overview = async () => ({}) as any;
    await router.configure({ policy: { enabled: true, maxReadCalls: 50 }, processingDisclosureAccepted: false } as any);
    expect(configure).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(validateAgency).not.toHaveBeenCalled();
  });

  it('requires vision when Chronicles is enabled after capture and never persists rejected activation', async () => {
    const configure = mock(async () => {});
    const validateAgency = mock(async (_purpose: string, images: boolean) => {
      if (images) throw new Error('Vision required');
    });
    const history = { setting: async () => ({ policy: { enabled: true }, chroniclesEnabled: false, rules: [] }), configure };
    const router = new HistoryRouter(history as any, { validateAgency } as any, {} as any, {} as any);
    await expect(router.configure({ chroniclesEnabled: true, processingDisclosureAccepted: true })).rejects.toThrow('Vision required');
    expect(validateAgency.mock.calls.at(-1)?.[0]).toBe('chronicle');
    expect(validateAgency.mock.calls.at(-1)?.[1]).toBe(true);
    expect(configure).not.toHaveBeenCalled();
  });

  it('considers linked capture for project Chronicle activation', async () => {
    const projectId = 'project';
    const validateAgency = mock(async (_purpose: string, images: boolean) => {
      if (images) throw new Error('Vision required');
    });
    const history = {
      setting: async (id?: string) =>
        id ? { chroniclesEnabled: false, policy: { enabled: false } } : { policy: { enabled: true }, rules: [{ projectId, authorized: true }] },
    };
    const router = new HistoryRouter(history as any, { validateAgency } as any, {} as any, {} as any);
    await expect(router.configure({ projectId, chroniclesEnabled: true, processingDisclosureAccepted: true })).rejects.toThrow('Vision required');
    expect(validateAgency.mock.calls.at(-1)?.[0]).toBe('chronicle');
    expect(validateAgency.mock.calls.at(-1)?.[1]).toBe(true);
  });

  it('rejects a new capture link to enabled project Chronicles without vision before saving', async () => {
    const configure = mock(async () => {});
    const validateAgency = mock(async () => {
      throw new Error('Vision required');
    });
    const history = { setting: async (id?: string) => (id ? { chroniclesEnabled: true } : { policy: { enabled: true }, rules: [] }), configure };
    const router = new HistoryRouter(history as any, { validateAgency } as any, {} as any, {} as any);
    await expect(router.configure({ rules: [{ id: 'rule', kind: 'app', pattern: 'editor', projectId: 'project', authorized: true }] } as any)).rejects.toThrow(
      'Vision required',
    );
    expect(validateAgency.mock.calls.at(-1)?.[0]).toBe('chronicle');
    expect(validateAgency.mock.calls.at(-1)?.[1]).toBe(true);
    expect(configure).not.toHaveBeenCalled();
  });

  it('checks existing project links when capture is enabled later', async () => {
    const configure = mock(async () => {});
    const validateAgency = mock(async () => {
      throw new Error('Vision required');
    });
    const history = {
      setting: async (id?: string) => (id ? { chroniclesEnabled: true } : { policy: { enabled: false }, rules: [{ projectId: 'project', authorized: true }] }),
      configure,
    };
    const router = new HistoryRouter(history as any, { validateAgency } as any, {} as any, {} as any);
    await expect(router.configure({ policy: { enabled: true }, processingDisclosureAccepted: true } as any)).rejects.toThrow('Vision required');
    expect(validateAgency.mock.calls.at(-1)?.[0]).toBe('chronicle');
    expect(validateAgency.mock.calls.at(-1)?.[1]).toBe(true);
    expect(configure).not.toHaveBeenCalled();
  });
});

describe('history-capture-auth', () => {
  it('accepts native credentials but rejects missing, malformed and browser-origin requests before data access', async () => {
    const setting = mock(async () => ({ policy: { enabled: false } }));
    const token = 'a'.repeat(64);
    const controller = new HistoryCaptureController({ setting } as any, { token } as any);
    await expect(controller.configuration()).rejects.toThrow('Unauthorized');
    await expect(controller.configuration(['bad'] as any)).rejects.toThrow('Unauthorized');
    await expect(controller.configuration('b'.repeat(64))).rejects.toThrow('Unauthorized');
    await expect(controller.configuration(token, 'http://localhost:5173')).rejects.toThrow('Unauthorized');
    await expect(controller.configuration(token, undefined, 'same-origin')).rejects.toThrow('Unauthorized');
    await expect(controller.ingest(token, {}, 'null')).rejects.toThrow('Unauthorized');
    await expect(controller.ingestSegment(token, {}, 'null')).rejects.toThrow('Unauthorized');
    expect(setting).not.toHaveBeenCalled();
    expect(await controller.configuration(token)).toEqual({ policy: { enabled: false } });
    expect(setting).toHaveBeenCalledTimes(1);
  });

  it('maps only typed capacity failures to a private-content-free 507 for both publication routes', async () => {
    const token = 'a'.repeat(64),
      principalId = crypto.randomUUID();
    let failure: Error = new HistoryStorageCapacityError();
    const publish = mock(async () => {
      throw failure;
    });
    const controller = new HistoryCaptureController({ principal: async () => principalId, ingest: publish, ingestSegment: publish } as any, { token } as any);
    const event = {
      deviceId: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      policyVersion: 1,
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-08',
      appId: 'fixture',
      title: 'Private title',
      text: 'Private evidence',
      accessibilityAvailable: true,
    };
    for (const operation of [() => controller.ingest(token, event), () => controller.ingestSegment(token, { events: [event] })]) {
      const error = await operation().then(
        () => null,
        (reason) => reason,
      );
      expect(error).toBeInstanceOf(HttpException);
      expect(error.getStatus()).toBe(507);
      expect(error.getResponse()).toEqual({
        statusCode: 507,
        code: 'HISTORY_STORAGE_CAPACITY',
        message: 'History storage capacity exceeded; pending capture was not acknowledged',
      });
    }
    failure = new HistoryStorageBusyError();
    const busy = await controller.ingestSegment(token, {}).catch((error) => error);
    expect(busy.getStatus()).toBe(503);
    expect(busy.getResponse()).toEqual({
      statusCode: 503,
      code: 'HISTORY_STORAGE_BUSY',
      message: 'History storage is busy; pending capture was not acknowledged',
    });
    failure = new Error('Private history storage budget exceeded');
    expect(await controller.ingestSegment(token, {}).catch((error) => error)).toBe(failure);
    const calls = publish.mock.calls.length;
    await expect(controller.ingestSegment(token, {}, 'null')).rejects.toThrow('Unauthorized');
    expect(publish.mock.calls.length).toBe(calls);
  });
});

describe('history-http-redaction', () => {
  it('redacts capture credentials and evidence from real Pino output including child request bindings', () => {
    const lines: string[] = [];
    const logger = pino(
      { redact: localHttpLogRedaction },
      {
        write: (line: string) => {
          lines.push(line);
        },
      },
    );
    logger
      .child({
        req: {
          method: 'POST',
          headers: { 'x-lilka-history-token': 'secret-token', authorization: 'private-auth', cookie: 'private-cookie' },
          body: { text: 'private-screen', screenshot: 'private-image' },
        },
      })
      .info('request completed');
    const output = lines.join('');
    for (const secret of ['secret-token', 'private-auth', 'private-cookie', 'private-screen', 'private-image']) expect(output).not.toContain(secret);
    expect(output).toContain('[REDACTED]');
    expect(output).toContain('request completed');
  });
});

describe('history-policy', () => {
  describe('Computer History policy', () => {
    it('requires a finite bounded execution deadline', () => {
      expect(HistoryPolicySchema.parse({}).maxExecutionSeconds).toBe(600);
      for (const maxExecutionSeconds of [NaN, Infinity, -1, 0, 29, 3601, 30.5]) {
        expect(HistoryPolicySchema.safeParse({ maxExecutionSeconds }).success).toBe(false);
      }
      for (const maxExecutionSeconds of [30, 3600]) expect(HistoryPolicySchema.parse({ maxExecutionSeconds }).maxExecutionSeconds).toBe(maxExecutionSeconds);
    });
    it('defaults to disabled and rejects invalid retention', () => {
      expect(HistoryPolicySchema.parse({}).enabled).toBe(false);
      expect(HistoryPolicySchema.safeParse({ screenshotDays: 31, textDays: 30 }).success).toBe(false);
    });

    it('keeps conflicting and unauthorized project evidence personal', () => {
      const event = { appId: 'browser', url: 'https://docs.example.com/page' };
      expect(
        attributeHistoryProject(event, [
          { projectId: 'a', authorized: true, kind: 'app', value: 'browser' },
          { projectId: 'b', authorized: true, kind: 'domain', value: 'example.com' },
        ]),
      ).toEqual({ projectId: null, ambiguous: true });
      expect(attributeHistoryProject(event, [{ projectId: 'a', authorized: false, kind: 'app', value: 'browser' }]).projectId).toBeNull();
    });

    it('does not match sibling folders or deceptive domains', () => {
      expect(
        attributeHistoryProject({ canonicalPath: '/work/project-other/file' }, [{ projectId: 'a', authorized: true, kind: 'folder', value: '/work/project' }])
          .projectId,
      ).toBeNull();
      expect(
        attributeHistoryProject({ url: 'https://notexample.com' }, [{ projectId: 'a', authorized: true, kind: 'domain', value: 'example.com' }]).projectId,
      ).toBeNull();
    });

    it('stops capture on lock, sensitive content, exclusion or idle', () => {
      const policy = HistoryPolicySchema.parse({ enabled: true, excludedDomains: ['example.com'] });
      const event = { url: 'https://allowed.example.org', locked: false, suspended: false, idleSeconds: 0, containsUnredactedSensitiveContent: false };
      expect(captureAllowed(policy, event)).toBe(true);
      for (const url of [undefined, '', 'file:///private/file', 'not a URL']) expect(captureAllowed(policy, { ...event, url })).toBe(false);
      for (const change of [
        { locked: true },
        { suspended: true },
        { idleSeconds: 300 },
        { containsUnredactedSensitiveContent: true },
        { url: 'https://sub.example.com' },
      ]) {
        expect(captureAllowed(policy, { ...event, ...change })).toBe(false);
      }
    });

    it('fails closed when app exclusions cannot be evaluated', () => {
      const policy = HistoryPolicySchema.parse({ enabled: true, excludedApps: ['private.app'] });
      const event = { locked: false, suspended: false, idleSeconds: 0, containsUnredactedSensitiveContent: false };
      for (const appId of [undefined, '', '   ', 'private.app']) expect(captureAllowed(policy, { ...event, appId })).toBe(false);
      expect(captureAllowed(policy, { ...event, appId: 'allowed.app' })).toBe(true);
      expect(captureAllowed({ ...policy, excludedApps: [] }, event)).toBe(true);
    });

    it('extracts history independently of Chronicles and prevents recursion', () => {
      expect(historyProcessingRoutes({ source: 'computer-history', historyEnabled: true, chroniclesEnabled: false, isCurationExecution: false })).toEqual({
        memory: true,
        chronicle: false,
      });
      expect(historyProcessingRoutes({ source: 'conversation', historyEnabled: false, chroniclesEnabled: true, isCurationExecution: false })).toEqual({
        memory: false,
        chronicle: true,
      });
      expect(historyProcessingRoutes({ source: 'execution', historyEnabled: true, chroniclesEnabled: true, isCurationExecution: true })).toEqual({
        memory: false,
        chronicle: false,
      });
    });

    it('deduplicates batch identities across retries but isolates scopes', () => {
      const input = {
        scopeType: 'user',
        scopeId: 'a',
        purpose: 'memory' as const,
        sources: [
          { id: '1', hash: 'a' },
          { id: '2', hash: 'b' },
        ],
      };
      expect(curationBatchKey(input)).toBe(curationBatchKey({ ...input, sources: [...input.sources].reverse().concat(input.sources[0]!) }));
      expect(curationBatchKey(input)).not.toBe(curationBatchKey({ ...input, scopeId: 'b' }));
    });
  });
});

describe('history-retention', () => {
  it('does not overlap sweeps and waits for maintenance before shutdown', async () => {
    let release!: () => void;
    const pending = new Promise<number>((resolve) => {
      release = () => resolve(0);
    });
    const expireAll = mock(() => pending);
    const recoverExpired = mock(async () => 0);
    const service = new HistoryRetentionService({ expireAll } as any, { recoverExpired } as any);
    const first = service.sweep();
    await service.sweep();
    expect(expireAll).toHaveBeenCalledTimes(1);
    expect(recoverExpired).toHaveBeenCalledTimes(1);
    let stopped = false;
    const shutdown = service.onModuleDestroy().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    expect(stopped).toBe(false);
    release();
    await Promise.all([first, shutdown]);
    expect(stopped).toBe(true);
    await service.sweep();
    expect(expireAll).toHaveBeenCalledTimes(1);
  });
});

describe('history-deletion-progress-contract', () => {
  it('projects cleanup counters without exposing private task cursors or claiming complete erasure', async () => {
    const operation: any = {
      id: randomUUID(),
      state: 'local-removed',
      sourceIds: [],
      chronicleIds: [],
      providerOperations: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      errorCode: null,
      executionCleanup: { version: 6, state: 'tasks-processed', afterTaskId: 'PRIVATE_CURSOR', checkpointsPurged: 2, snapshotsPurged: 3, messagesPurged: 4 },
    };
    const result = HistoryDeletionResponseSchema.parse(publicHistoryDeletion(operation));
    expect(result.executionCleanup?.state).toBe('processed');
    expect(result.executionCleanup?.messages).toBe(4);
    expect(result.completeErasureVerified).toBe(false);
    operation.providerOperations = [
      {
        writeId: randomUUID(),
        backend: 'operational',
        scopeType: 'user',
        scopeId: randomUUID(),
        action: 'remove',
        state: 'logical-removed',
        residuals: 'present',
        checkpointEvidence: {
          checkpoint: 'a'.repeat(40),
          inspectedAt: new Date().toISOString(),
          commits: 2,
          objects: 12,
          privateBody: 'PRIVATE_EVIDENCE',
        },
      },
    ];
    const residual = HistoryDeletionResponseSchema.parse(publicHistoryDeletion(operation));
    expect(residual.providers[0]?.residuals).toBe('present');
    expect(residual.completeErasureVerified).toBe(false);
    expect(residual.providers[0]?.checkpointEvidence?.checkpoint).toBe('a'.repeat(40));
    expect(JSON.stringify(publicHistoryDeletion(operation))).not.toContain('PRIVATE_EVIDENCE');
    expect(JSON.stringify(result)).not.toContain('PRIVATE_CURSOR');
    operation.executionCleanup.version = 4;
    expect(publicHistoryDeletion(operation).executionCleanup?.state).toBe('pending');
    const calls: string[] = [];
    const router = new HistoryDeletionRouter(
      {
        removeLocalArtifacts: async () => {
          calls.push('local');
        },
        advanceExecutionCleanup: async () => {
          calls.push('execution');
        },
        status: async () => operation,
      } as any,
      {
        removeRecords: async () => {
          calls.push('remove');
        },
        reconcileRecords: async () => {
          calls.push('reconcile');
        },
        cleanupOperationalSql: async () => {
          calls.push('sql');
        },
      } as any,
    );
    await router.resume({ id: operation.id });
    expect(calls).toEqual(['local', 'execution', 'remove', 'reconcile', 'sql']);
  });
});

describe('history-document-path', () => {
  test('resolves native local documents without reading contents or treating titles as paths', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'history-document-'));
    try {
      const document = join(directory, 'synthetic ação.txt');
      await writeFile(document, 'Synthetic fixture only.');
      const url = pathToFileURL(document).href;
      expect(await resolveHistoryDocumentPath(url)).toBe(await realpath(document));
      const alias = join(directory, 'alias.txt');
      await symlink(document, alias);
      expect(await resolveHistoryDocumentPath(pathToFileURL(alias).href)).toBe(await realpath(document));
      expect(await isCurrentHistoryDocumentPath(await realpath(document))).toBe(true);
      expect(await isCurrentHistoryDocumentPath(alias)).toBe(false);
      expect(await isCurrentHistoryDocumentPath(directory)).toBe(false);
      expect(await isCurrentHistoryDocumentPath('relative.txt')).toBe(false);
      expect(await isCurrentHistoryDocumentPath('/missing/history-document.txt')).toBe(false);
      for (const invalid of [
        document,
        'window title',
        'https://example.com/file',
        'file://remote/share/document',
        `${url}?query`,
        `${url}#fragment`,
        `${url}%00`,
        `${url}%0a`,
        `${url}\n`,
        pathToFileURL(directory).href,
        pathToFileURL(join(directory, 'missing')).href,
        'file:///invalid%2Fencoded',
        'x'.repeat(8193),
      ]) {
        expect(await resolveHistoryDocumentPath(invalid)).toBeNull();
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('history-envelope-immutability', () => {
  it('requires personal curation ownership to match the responsible principal', () => {
    const principalId = randomUUID();
    const authority = { principalId, batchId: randomUUID(), policyVersion: 1, target: { type: 'user', id: principalId } };
    expect(CurationAuthoritySchema.safeParse(authority).success).toBe(true);
    expect(CurationAuthoritySchema.safeParse({ ...authority, target: { type: 'user', id: randomUUID() } }).success).toBe(false);
    // Project IDs are distinct identities; service-level project authorization is
    // still mandatory and is not granted by this structural contract.
    expect(CurationAuthoritySchema.safeParse({ ...authority, target: { type: 'project', id: randomUUID() } }).success).toBe(true);
  });

  it('preserves curator envelopes while accepting omitted fields and equivalent JSON object order', () => {
    const previous = { curation: { principalId: 'owner', target: { type: 'user', id: 'owner' }, policyVersion: 1 } };
    expect(() => check(previous, undefined)).not.toThrow();
    expect(() => check(previous, { curation: { policyVersion: 1, target: { id: 'owner', type: 'user' }, principalId: 'owner' } })).not.toThrow();
    expect(() => check(previous, null)).toThrow('immutable');
    expect(() => check(null, previous)).toThrow('immutable');
    expect(() => check(previous, { curation: { ...previous.curation, policyVersion: 2 } })).toThrow('immutable');
    expect(() => check(null, null)).not.toThrow();
  });

  it('rejects mutation or removal of an approved stage snapshot', () => {
    const principalId = randomUUID();
    const binding = { stepId: randomUUID(), agencyId: randomUUID(), stage: 'classify' };
    const curation = { principalId, batchId: randomUUID(), policyVersion: 1, target: { type: 'user', id: principalId }, stageBindings: [binding] };
    expect(() => check({ curation }, { curation: structuredClone(curation) })).not.toThrow();
    expect(() => check({ curation }, { curation: { ...curation, stageBindings: [{ ...binding, stage: 'operational' }] } })).toThrow('immutable');
    expect(() => check({ curation }, { curation: { ...curation, stageBindings: undefined } })).toThrow('immutable');
  });
});

describe('history-folder-attribution', () => {
  test('folder attribution remains within the current project root and preserves ambiguity', async () => {
    const temporary = await mkdtemp(join(tmpdir(), 'history-folder-'));
    try {
      const base = await realpath(temporary),
        root = join(base, 'project'),
        sibling = join(base, 'project-other');
      await mkdir(root);
      await mkdir(sibling);
      await writeFile(join(root, 'document.txt'), 'synthetic');
      const rule = { projectId: 'a', authorized: true, kind: 'folder' as const, value: root };
      const event = { canonicalPath: join(root, 'document.txt'), appId: 'editor' };
      expect(await verifiedHistoryFolder(root, root)).toBe(true);
      expect(await verifiedHistoryFolder(sibling, root)).toBe(false);
      await symlink(sibling, join(root, 'alias'));
      expect(await verifiedHistoryFolder(join(root, 'alias'), root)).toBe(false);
      expect(await attributeCurrentHistoryProject(event, [rule], async () => ({ localFolderPath: root }))).toEqual({ projectId: 'a', ambiguous: false });
      expect(await attributeCurrentHistoryProject(event, [rule], async () => ({ localFolderPath: sibling }))).toEqual({ projectId: null, ambiguous: false });
      expect(
        await attributeCurrentHistoryProject(event, [rule, { ...rule, projectId: 'b', kind: 'app', value: 'editor' }], async () => {
          throw new Error('Must preserve conflict');
        }),
      ).toEqual({ projectId: null, ambiguous: true });
      await expect(
        attributeCurrentHistoryProject(event, [rule], async () => {
          throw new Error('Permission revoked');
        }),
      ).rejects.toThrow('Permission revoked');
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });
});

describe('history-journal-transport', () => {
  it('returns indistinguishable not-found responses for inaccessible curation journals', async () => {
    for (const reason of ['Curation batch not found', 'Project history requires local project ownership', 'History account changed']) {
      const handler = new HistoryRouter(
        {
          executionJournal: async () => {
            throw new BadRequestException(reason);
          },
        } as any,
        {} as any,
        {} as any,
        {} as any,
      );
      const trpc = initTRPC.create();
      const router = trpc.router({ journal: trpc.procedure.query(() => handler.executionJournal({ batchId: '00000000-0000-4000-8000-000000000000' })) });
      const response = await fetchRequestHandler({
        endpoint: '/trpc',
        req: new Request('http://localhost/trpc/journal'),
        router,
        createContext: async () => ({}),
      });
      expect(response.status).toBe(404);
      const body = await response.text();
      expect(body).toContain('Curation journal unavailable');
      expect(body).not.toContain(reason);
    }
  });
});

describe('history-overview.dto', () => {
  it('preserves Chronicle processing provenance in the public response contract', () => {
    const chronicle = {
      id: randomUUID(),
      localDate: '2026-09-07',
      revision: 2,
      summary: 'Supported result',
      entries: null,
      sources: [],
      evidence: [],
      batchId: randomUUID(),
      taskId: randomUUID(),
      agencyVersion: 'curation-v2',
      promptVersion: 'sha256:fixture',
      createdAt: '2026-09-08T01:00:00.000Z',
    };
    const result = HistoryOverviewSchema.shape.chronicles.parse([
      {
        ...chronicle,
        privatePrompt: 'must not cross the response boundary',
      },
    ]);
    expect(result).toEqual([chronicle]);
    for (const field of ['batchId', 'agencyVersion', 'promptVersion']) {
      const incomplete: Record<string, unknown> = { ...chronicle };
      delete incomplete[field];
      expect(HistoryOverviewSchema.shape.chronicles.safeParse([incomplete]).success).toBe(false);
    }
  });
});

describe('history-rpc-error-stack', () => {
  it('omits private stack data while retaining public error classification', () => {
    const input = { code: 'NOT_FOUND', httpStatus: 404, path: 'historyRouter.executionJournal', stack: 'private diagnostic /Users/private/history/file' };
    expect(publicRpcErrorData(input)).toEqual({ code: 'NOT_FOUND', httpStatus: 404, path: 'historyRouter.executionJournal' });
    expect(JSON.stringify(publicRpcErrorData(input))).not.toContain('private');
    expect(input.stack).toContain('private diagnostic');
    expect(publicRpcErrorData({ stack: undefined })).toEqual({});
  });
});

describe('history-storage-usage', () => {
  it('binds physical usage to current owner and distinguishes unavailable from zero', async () => {
    const owner = crypto.randomUUID();
    let principal = owner,
      fail = false,
      swap = false;
    const service = new HistoryService(
      {} as any,
      {} as any,
      {
        inventory: async (id: string, authorize: () => Promise<void>) => {
          expect(id).toBe(owner);
          if (swap) principal = crypto.randomUUID();
          await authorize();
          if (fail) throw new Error('private/path/should/not/leak');
          return { bytes: 0, files: 0, observedAt: new Date().toISOString() };
        },
      } as any,
    );
    service.principal = async () => principal;
    expect(HistoryStorageUsageSchema.parse(await service.storageUsage())).toMatchObject({ state: 'measured', bytes: 0, atomic: false });
    fail = true;
    expect(await service.storageUsage()).toEqual({ state: 'unavailable' });
    swap = true;
    await expect(service.storageUsage()).rejects.toThrow('account changed');
    expect(HistoryStorageInputSchema.safeParse({ principalId: owner }).success).toBe(false);
  });

  it('coalesces concurrent measurements but starts a fresh scan after completion', async () => {
    const owner = crypto.randomUUID();
    let calls = 0,
      release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const service = new HistoryService(
      {} as any,
      {} as any,
      {
        inventory: async () => {
          calls++;
          await gate;
          return { bytes: calls, files: 1, observedAt: new Date().toISOString() };
        },
      } as any,
    );
    service.principal = async () => owner;
    const first = service.storageUsage(),
      second = service.storageUsage();
    await Promise.resolve();
    expect(calls).toBe(1);
    release();
    const results = await Promise.all([first, second]);
    expect(results[0]).toEqual(results[1]);
    expect(await service.storageUsage()).toMatchObject({ state: 'measured', bytes: 2 });
    expect(calls).toBe(2);
  });

  it('releases a failed shared measurement and reauthorizes each waiting caller', async () => {
    const owner = crypto.randomUUID();
    let principal = owner;
    let calls = 0,
      release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const service = new HistoryService(
      {} as any,
      {} as any,
      {
        inventory: async () => {
          calls++;
          if (calls === 1) {
            await gate;
            throw new Error('synthetic filesystem failure');
          }
          return { bytes: 12, files: 1, observedAt: new Date().toISOString() };
        },
      } as any,
    );
    service.principal = async () => principal;
    const first = service.storageUsage(),
      second = service.storageUsage();
    const settled = Promise.allSettled([first, second]);
    await Promise.resolve();
    expect(calls).toBe(1);
    principal = crypto.randomUUID();
    release();
    const results = await settled;
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    principal = owner;
    expect(await service.storageUsage()).toMatchObject({ state: 'measured', bytes: 12 });
    expect(calls).toBe(2);
  });
});

describe('history-task-log-privacy', () => {
  it('keeps task evidence out of repository logs while preserving persistence payloads', async () => {
    const logs: string[] = [],
      writes: unknown[] = [];
    const secret = 'SYNTHETIC_PRIVATE_CAPTURE_DO_NOT_LOG';
    const repository = {
      create: (data: unknown) => data,
      save: async (data: any) => {
        writes.push(data);
        return Array.isArray(data) ? data.map((item) => ({ ...item, id: 'task' })) : { ...data, id: 'task' };
      },
      update: async (_id: string, data: unknown) => {
        writes.push(data);
      },
      findOne: async () => ({ id: 'task' }),
      find: async () => [],
    };
    const adapter = new TaskRepositoryAdapter({ debug: (value: string) => logs.push(value) } as any, repository as any);
    const input = {
      type: 'agency',
      input: secret,
      context: { evidence: secret },
      attachments: [{ name: secret }],
      triggerExecution: { payload: secret },
    } as any;
    await adapter.create(input);
    await adapter.createMany([input]);
    await adapter.update({ id: 'task', input: secret, output: secret, context: { evidence: secret } } as any);
    await adapter.updateExecutionState('task', TaskStatus.COMPLETED, secret);
    expect(logs.join('\n')).not.toContain(secret);
    expect(logs.join('\n')).toContain('Updating task execution');
    expect(writes).toHaveLength(4);
    expect(JSON.stringify(writes)).toContain(secret);
  });
});
