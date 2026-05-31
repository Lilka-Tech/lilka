export interface CreateProjectCommand {
  name: string;
  emoji?: string | null;
  description?: string | null;
  visibility: 'private' | 'shared';
  snapshot: Record<string, unknown>;
}

export interface SyncProjectCommand {
  id: string;
  version: number;
  snapshot: Record<string, unknown>;
}
