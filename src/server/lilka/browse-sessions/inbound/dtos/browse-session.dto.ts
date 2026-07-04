import { z } from 'zod';
import type { BrowseSessionEntity } from '../../domain/entities/browse-session.entity';
import { MAX_BROWSE_REFRESH_INTERVAL_MINUTES, MIN_BROWSE_REFRESH_INTERVAL_MINUTES } from '../../domain/types/browse-session.types';

export const BrowseSessionScopeSchema = z.enum(['user', 'project', 'agency', 'agent']);
export const BrowseSessionTargetSchema = z.enum(['local', 'remote', 'auto-connect', 'cdp']);
export const BrowseSessionStatusSchema = z.enum(['created', 'starting', 'active', 'stopped', 'error', 'expired']);

export const BrowseSessionMetadataSchema = z
  .object({
    cdp: z.string().nullable().optional(),
    browserbaseContextId: z.string().nullable().optional(),
    lastTitle: z.string().nullable().optional(),
    lastSnapshot: z.string().nullable().optional(),
    lastScreenshotPath: z.string().nullable().optional(),
    refreshError: z.string().nullable().optional(),
  })
  .strict();

export const BrowseSessionResponseSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    cliSessionName: z.string(),
    scope: BrowseSessionScopeSchema,
    projectId: z.string().nullable(),
    agencyId: z.string().nullable(),
    agentId: z.string().nullable(),
    target: BrowseSessionTargetSchema,
    headless: z.boolean(),
    defaultForScope: z.boolean(),
    status: BrowseSessionStatusSchema,
    lastUrl: z.string().nullable(),
    refreshEnabled: z.boolean(),
    refreshIntervalMinutes: z.number().int(),
    refreshUrl: z.string().nullable(),
    lastRefreshAt: z.coerce.date().nullable(),
    lastUsedAt: z.coerce.date().nullable(),
    lastSnapshotAt: z.coerce.date().nullable(),
    lastScreenshotAt: z.coerce.date().nullable(),
    metadata: BrowseSessionMetadataSchema.nullable(),
    createdAt: z.coerce.date(),
    updatedAt: z.coerce.date(),
  })
  .strict();

export const BrowseSessionListResponseSchema = z.array(BrowseSessionResponseSchema);

export const QueryBrowseSessionsSchema = z
  .object({
    scope: BrowseSessionScopeSchema.optional(),
    projectId: z.uuid().nullable().optional(),
    agencyId: z.uuid().nullable().optional(),
    agentId: z.uuid().nullable().optional(),
    status: BrowseSessionStatusSchema.optional(),
  })
  .optional();

export const QueryBrowseSessionByIdSchema = z.object({ id: z.uuid() }).strict();

export const CreateBrowseSessionSchema = z
  .object({
    name: z.string().min(1),
    scope: BrowseSessionScopeSchema,
    projectId: z.uuid().nullable().optional(),
    agencyId: z.uuid().nullable().optional(),
    agentId: z.uuid().nullable().optional(),
    target: BrowseSessionTargetSchema.optional(),
    headless: z.boolean().optional(),
    defaultForScope: z.boolean().optional(),
    refreshEnabled: z.boolean().optional(),
    refreshIntervalMinutes: z.number().int().min(MIN_BROWSE_REFRESH_INTERVAL_MINUTES).max(MAX_BROWSE_REFRESH_INTERVAL_MINUTES).optional(),
    refreshUrl: z.string().nullable().optional(),
    cdp: z.string().nullable().optional(),
    browserbaseContextId: z.string().nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.scope === 'project' && !data.projectId) ctx.addIssue({ code: 'custom', path: ['projectId'], message: 'projectId is required' });
    if (data.scope === 'agency' && !data.agencyId) ctx.addIssue({ code: 'custom', path: ['agencyId'], message: 'agencyId is required' });
    if (data.scope === 'agent' && !data.agentId) ctx.addIssue({ code: 'custom', path: ['agentId'], message: 'agentId is required' });
    if (data.target === 'cdp' && !data.cdp?.trim()) ctx.addIssue({ code: 'custom', path: ['cdp'], message: 'cdp is required for cdp sessions' });
  });

export const UpdateBrowseSessionSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    target: BrowseSessionTargetSchema.optional(),
    headless: z.boolean().optional(),
    defaultForScope: z.boolean().optional(),
    status: BrowseSessionStatusSchema.optional(),
    refreshEnabled: z.boolean().optional(),
    refreshIntervalMinutes: z.number().int().min(MIN_BROWSE_REFRESH_INTERVAL_MINUTES).max(MAX_BROWSE_REFRESH_INTERVAL_MINUTES).optional(),
    refreshUrl: z.string().nullable().optional(),
  })
  .strict();

export const OpenBrowseLoginWindowSchema = z
  .object({
    id: z.uuid(),
    url: z.string().min(1),
    wait: z.enum(['load', 'domcontentloaded', 'networkidle']).optional(),
  })
  .strict();

export const TestBrowseSessionSchema = z
  .object({
    id: z.uuid(),
    url: z.string().min(1).optional(),
    includeScreenshot: z.boolean().optional(),
  })
  .strict();

export const BrowseSessionTestResponseSchema = z
  .object({
    ok: z.boolean(),
    url: z.string().nullable(),
    title: z.string().nullable(),
    snapshot: z.string().nullable(),
    screenshot: z
      .object({
        mimeType: z.string(),
        data: z.string(),
      })
      .nullable(),
    error: z.string().nullable(),
  })
  .strict();

export type CreateBrowseSessionDto = z.infer<typeof CreateBrowseSessionSchema>;
export type UpdateBrowseSessionDto = z.infer<typeof UpdateBrowseSessionSchema>;
export type OpenBrowseLoginWindowDto = z.infer<typeof OpenBrowseLoginWindowSchema>;
export type TestBrowseSessionDto = z.infer<typeof TestBrowseSessionSchema>;
export type BrowseSessionResponse = z.infer<typeof BrowseSessionResponseSchema>;

export function toBrowseSessionResponse(entity: BrowseSessionEntity): BrowseSessionResponse {
  return {
    id: entity.id,
    name: entity.name,
    cliSessionName: entity.cliSessionName,
    scope: entity.scope,
    projectId: entity.projectId ?? null,
    agencyId: entity.agencyId ?? null,
    agentId: entity.agentId ?? null,
    target: entity.target,
    headless: entity.headless,
    defaultForScope: entity.defaultForScope,
    status: entity.status,
    lastUrl: entity.lastUrl ?? null,
    refreshEnabled: entity.refreshEnabled,
    refreshIntervalMinutes: entity.refreshIntervalMinutes,
    refreshUrl: entity.refreshUrl ?? null,
    lastRefreshAt: entity.lastRefreshAt ?? null,
    lastUsedAt: entity.lastUsedAt ?? null,
    lastSnapshotAt: entity.lastSnapshotAt ?? null,
    lastScreenshotAt: entity.lastScreenshotAt ?? null,
    metadata: entity.metadata ?? null,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toBrowseSessionListResponse(entities: BrowseSessionEntity[]): BrowseSessionResponse[] {
  return entities.map((entity) => toBrowseSessionResponse(entity));
}
