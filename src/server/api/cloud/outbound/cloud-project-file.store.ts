import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CloudProjectFileStorePort, type FileBlobRef } from '../domain/cloud-project-file.port';

const CHECKSUM_PREFIX = 'sha256:';

function blobChecksum(bytes: Uint8Array): string {
  return `${CHECKSUM_PREFIX}${createHash('sha256').update(bytes).digest('hex')}`;
}

export class CloudProjectFileStore extends CloudProjectFileStorePort {
  constructor(private readonly root: string) {
    super();
    if (!path.isAbsolute(root)) throw new Error('Project file store root must be absolute');
  }

  async put(tenantId: string, projectId: string, bytes: Uint8Array): Promise<FileBlobRef> {
    this.assertIdentity(tenantId);
    this.assertIdentity(projectId);
    const checksum = blobChecksum(bytes);
    const objectKey = `${tenantId}/${projectId}/files/${checksum.slice(CHECKSUM_PREFIX.length)}`;
    const target = this.pathFor(objectKey);
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const temporary = `${target}.${randomBytes(8).toString('hex')}.tmp`;
    await writeFile(temporary, bytes, { mode: 0o600 });
    await rename(temporary, target);
    return { objectKey, checksum, size: bytes.byteLength };
  }

  async read(ref: FileBlobRef, tenantId: string): Promise<Uint8Array> {
    if (!ref.objectKey.startsWith(`${tenantId}/`)) throw new Error('Project file does not belong to tenant');
    const bytes = await readFile(this.pathFor(ref.objectKey));
    if (blobChecksum(bytes) !== ref.checksum) throw new Error('Project file checksum mismatch');
    if (bytes.byteLength !== ref.size) throw new Error('Project file size mismatch');
    return bytes;
  }

  async delete(objectKey: string, tenantId: string): Promise<void> {
    if (!objectKey.startsWith(`${tenantId}/`)) throw new Error('Project file does not belong to tenant');
    await unlink(this.pathFor(objectKey)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }

  private pathFor(objectKey: string) {
    return path.join(this.root, createHash('sha256').update(objectKey).digest('hex'));
  }

  private assertIdentity(value: string) {
    if (!/^[a-zA-Z0-9:_-]{1,128}$/.test(value)) throw new Error('Invalid project file store identity');
  }
}
