import type { BrowseSessionEntity, BrowseSessionScope, BrowseSessionStatus, BrowseSessionTarget } from '../entities/browse-session.entity';

export const MIN_BROWSE_REFRESH_INTERVAL_MINUTES = 1;
export const MAX_BROWSE_REFRESH_INTERVAL_MINUTES = 1440;

export type BrowseSessionContext = {
  projectId?: string | null;
  agencyId?: string | null;
  agentId?: string | null;
};

export type CreateBrowseSessionInput = {
  name: string;
  scope: BrowseSessionScope;
  projectId?: string | null;
  agencyId?: string | null;
  agentId?: string | null;
  target?: BrowseSessionTarget;
  headless?: boolean;
  defaultForScope?: boolean;
  refreshEnabled?: boolean;
  refreshIntervalMinutes?: number;
  refreshUrl?: string | null;
  cdp?: string | null;
  browserbaseContextId?: string | null;
};

export type UpdateBrowseSessionInput = Partial<
  Pick<
    BrowseSessionEntity,
    | 'name'
    | 'target'
    | 'headless'
    | 'defaultForScope'
    | 'status'
    | 'lastUrl'
    | 'refreshEnabled'
    | 'refreshIntervalMinutes'
    | 'refreshUrl'
    | 'lastRefreshAt'
    | 'lastUsedAt'
    | 'lastSnapshotAt'
    | 'lastScreenshotAt'
    | 'metadata'
  >
> & { id: string };

export type BrowseSessionQuery = {
  scope?: BrowseSessionScope;
  projectId?: string | null;
  agencyId?: string | null;
  agentId?: string | null;
  status?: BrowseSessionStatus;
};

export type BrowseCliTargetOptions = {
  session: string;
  target?: BrowseSessionTarget;
  headless?: boolean;
  headed?: boolean;
  cdp?: string | null;
  targetId?: string | null;
  timeoutMs?: number;
};

export type BrowseCliResult = {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  command: string;
};
