import { homedir } from 'node:os';
import type { DataSource } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';

/** The first bootstrap creates the default after native templates are ready. */
export async function existingDefaultProjectId(database?: DataSource): Promise<string | null> {
  if (!database?.hasMetadata?.(ProjectEntity)) return null;
  const project = await database.getRepository(ProjectEntity).findOne({ where: { localFolderPath: homedir() }, select: ['id'] });
  return project?.id ?? null;
}
