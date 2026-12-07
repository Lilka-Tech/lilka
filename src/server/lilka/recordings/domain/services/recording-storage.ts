import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';

export async function assertRecordingPath(projectId: string, filename?: string): Promise<string> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) throw new BadRequestException('Projeto da gravação inválido.');
  if (filename !== undefined && !/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9]+)+$/.test(filename)) throw new BadRequestException('Nome de arquivo da gravação inválido.');
  const root = resolveLilkaDataDirectory();
  const directory = path.join(root, 'recordings', projectId);
  for (const entry of [root, path.join(root, 'recordings'), directory]) {
    try {
      const stat = await fs.lstat(entry);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new BadRequestException('A pasta de gravações não pode atravessar links simbólicos ou arquivos.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return filename === undefined ? directory : path.join(directory, filename);
}

/**
 * Best-effort removal of a recording file whose database row was already
 * deleted (e.g. cascaded with its project). Never throws: the row is gone, so a
 * leftover file is a cleanup concern, not a correctness one.
 */
export async function removeRecordingFileBestEffort(projectId: string, filename: string): Promise<void> {
  try {
    const file = await assertRecordingPath(projectId, filename);
    const stat = await fs.lstat(file);
    if (stat.isFile() && !stat.isSymbolicLink()) await fs.rm(file, { force: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    console.warn(`Pending recording file cleanup for ${projectId}/${filename}: ${String(error)}`);
  }
}

export async function removeRecordingFileAtomically<T>(projectId: string, filename: string, commit: () => Promise<T>): Promise<T> {
  const file = await assertRecordingPath(projectId, filename);
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new BadRequestException('O arquivo da gravação não é um arquivo regular. O registro foi preservado.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return commit();
    throw error;
  }
  const temporary = await fs.mkdtemp(path.join(path.dirname(file), '.lilka-removal-'));
  const backup = path.join(temporary, filename);
  let backedUp = false;
  let committed = false;
  try {
    await fs.rename(file, backup);
    backedUp = true;
    const result = await commit();
    committed = true;
    return result;
  } catch (error) {
    if (backedUp) {
      try {
        await fs.rename(backup, file);
        backedUp = false;
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], `Falha na recuperação da gravação. Backup preservado: ${backup}`);
      }
    }
    throw error;
  } finally {
    if (committed || !backedUp)
      await fs.rm(temporary, { recursive: true, force: true }).catch((error) => console.warn(`Limpeza pendente da gravação: ${temporary}: ${String(error)}`));
  }
}
