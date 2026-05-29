export type RemoteProject = {
  id: string;
  name: string;
  emoji: string | null;
  description: string | null;
  visibility: string;
  inviteCode: string | null;
  snapshot: Record<string, unknown>;
  version: number;
};

export type SyncResult = {
  status: 'ok' | 'conflict';
  version: number;
  snapshot: Record<string, unknown>;
};

export abstract class ProjectSyncContract {
  abstract listRemoteProjects(): Promise<RemoteProject[]>;
  abstract createRemoteProject(data: {
    name: string;
    emoji?: string | null;
    description?: string | null;
    visibility: string;
    snapshot: Record<string, unknown>;
  }): Promise<RemoteProject>;
  abstract syncRemoteProject(id: string, version: number, snapshot: Record<string, unknown>): Promise<SyncResult>;
}
