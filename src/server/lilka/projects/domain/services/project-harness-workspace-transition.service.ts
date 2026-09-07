import { access, readFile, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ConflictException } from '@nestjs/common';
import { parseDocument } from 'yaml';
import type { ProjectEntity } from '../entities/project.entity';
import { HARNESS_DIRECTORY_NAME, HarnessManifestSchema } from '@/server/shared/schemas/harness-git.schema';

type HarnessLocationInput = Pick<ProjectEntity, 'localFolderPath' | 'harnessRepositoryPath'>;

function harnessRoot(project: HarnessLocationInput): string | null {
  const dedicated = project.harnessRepositoryPath?.trim();
  if (dedicated) return resolve(dedicated);
  const workspace = project.localFolderPath?.trim();
  return workspace ? join(resolve(workspace), HARNESS_DIRECTORY_NAME) : null;
}

async function hasManifest(root: string | null): Promise<boolean> {
  if (!root) return false;
  return access(join(root, 'manifest.yaml'))
    .then(() => true)
    .catch(() => false);
}

async function assertEmbeddedHarnessCanBeAdopted(root: string, projectId: string): Promise<void> {
  const manifestPath = join(root, 'manifest.yaml');
  let source: string;
  try {
    source = await readFile(manifestPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw new ConflictException(`Não foi possível validar o Harness existente em ${root}.`);
  }

  try {
    const document = parseDocument(source, { prettyErrors: true, strict: true });
    if (document.errors.length) throw document.errors[0];
    const manifest = HarnessManifestSchema.parse(document.toJS({ maxAliasCount: 0 }));
    if (manifest.project.originId && manifest.project.originId !== projectId) {
      throw new ConflictException(`A pasta ${root} contém um Harness originado por outro projeto e não pode ser adotada silenciosamente.`);
    }
  } catch (error) {
    if (error instanceof ConflictException) throw error;
    throw new ConflictException(`A pasta ${root} contém um Harness inválido e não pode ser adotada silenciosamente.`);
  }
}

/**
 * Validates a project-root change before persistence and reports configured
 * Harness data that will remain at the previous effective location.
 */
export async function inspectProjectHarnessWorkspaceTransition(
  current: Pick<ProjectEntity, 'id' | 'localFolderPath' | 'harnessRepositoryPath'>,
  next: HarnessLocationInput,
): Promise<{ orphanedHarnessPath: string | null; locationChanged: boolean }> {
  const previousRoot = harnessRoot(current);
  const nextRoot = harnessRoot(next);
  if (previousRoot === nextRoot) return { orphanedHarnessPath: null, locationChanged: false };

  // Dedicated roots are validated by HarnessRepositoryPolicyService. Embedded
  // roots additionally need provenance validation before the project adopts
  // an already configured `.lilka` after a workspace change.
  if (!next.harnessRepositoryPath?.trim() && nextRoot) await assertEmbeddedHarnessCanBeAdopted(nextRoot, current.id);

  return { orphanedHarnessPath: previousRoot && (await hasManifest(previousRoot)) ? await realpath(previousRoot) : null, locationChanged: true };
}
