import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CloudLilkaBundleRef } from '@/server/shared/cloud/cloud-lilka-bundle';
import { bundleChecksum, CLOUD_LILKA_BUNDLE_ENCODING, CLOUD_LILKA_BUNDLE_FORMAT } from '@/server/shared/cloud/cloud-lilka-bundle';
import { CloudPublishedBundlePort } from '../domain/cloud-ports';

export class CloudPublishedBundleStore extends CloudPublishedBundlePort {
  constructor(
    private readonly root: string,
    private readonly partitionByTenant = false,
  ) {
    super();
    if (!path.isAbsolute(root)) throw new Error('Published bundle root must be absolute');
  }

  async put(publisherId: string, bytes: Uint8Array): Promise<CloudLilkaBundleRef> {
    this.assertIdentity(publisherId);
    const checksum = bundleChecksum(bytes);
    const objectKey = `${publisherId}/bundles/${checksum.slice('sha256:'.length)}/bundle.tar.gz`;
    const target = this.pathFor(objectKey);
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const temporary = `${target}.${randomBytes(8).toString('hex')}.tmp`;
    await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
    await rename(temporary, target);
    return { format: CLOUD_LILKA_BUNDLE_FORMAT, encoding: CLOUD_LILKA_BUNDLE_ENCODING, objectKey, checksum, size: bytes.byteLength };
  }

  async read(ref: CloudLilkaBundleRef, publisherId: string): Promise<Uint8Array> {
    if (!ref.objectKey.startsWith(`${publisherId}/`)) throw new Error('Harness bundle does not belong to publisher');
    if (ref.format !== CLOUD_LILKA_BUNDLE_FORMAT || ref.encoding !== CLOUD_LILKA_BUNDLE_ENCODING) throw new Error('Unsupported harness bundle reference');
    const bytes = await readFile(this.pathFor(ref.objectKey));
    if (bundleChecksum(bytes) !== ref.checksum) throw new Error('Harness bundle checksum mismatch');
    if (bytes.byteLength !== ref.size) throw new Error('Harness bundle size mismatch');
    return bytes;
  }

  async delete(objectKey: string, publisherId: string): Promise<void> {
    if (!objectKey.startsWith(`${publisherId}/`)) throw new Error('Harness bundle does not belong to publisher');
    await unlink(this.pathFor(objectKey)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }

  private pathFor(objectKey: string) {
    const digest = createHash('sha256').update(objectKey).digest('hex');
    if (!this.partitionByTenant) return path.join(this.root, digest);
    const tenantId = objectKey.split('/', 1)[0];
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(tenantId)) throw new Error('Invalid artifact tenant');
    return path.join(this.root, tenantId, digest);
  }

  private assertIdentity(value: string) {
    if (!/^[a-zA-Z0-9:_-]{1,128}$/.test(value)) throw new Error('Invalid bundle publisher identity');
  }
}
