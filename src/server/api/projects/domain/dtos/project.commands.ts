import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';

export interface CreateProjectCommand {
  name: string;
  icon?: string | null;
  image?: string | null;
  description?: string | null;
  visibility: 'private' | 'shared';
  snapshot: ProjectSnapshot;
}

export interface SyncProjectCommand {
  id: string;
  version: number;
  snapshot: ProjectSnapshot;
}
