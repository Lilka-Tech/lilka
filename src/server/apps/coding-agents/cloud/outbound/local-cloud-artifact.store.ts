import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface StoredCloudArtifact {
  objectKey: string;
  checksum: string;
  size: number;
}

/** Single-node artifact adapter. Production can replace it with S3/MinIO without exposing filesystem paths. */
export class LocalCloudArtifactStore {
  constructor(
    private readonly root: string,
    private readonly signingKey: Buffer,
    private readonly partitionByTenant = false,
  ) {
    if (!path.isAbsolute(root)) throw new Error('Artifact root must be absolute');
    if (signingKey.length < 32) throw new Error('Artifact signing key must contain at least 32 bytes');
  }

  async put(tenantId: string, runId: string, bytes: Uint8Array): Promise<StoredCloudArtifact> {
    this.assertIdentity(tenantId);
    this.assertIdentity(runId);
    const checksum = createHash('sha256').update(bytes).digest('hex');
    const objectKey = `${tenantId}/${runId}/${checksum}`;
    const target = this.pathFor(objectKey);
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const temporary = `${target}.${randomBytes(8).toString('hex')}.tmp`;
    await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
    await rename(temporary, target);
    return { objectKey, checksum: `sha256:${checksum}`, size: bytes.byteLength };
  }

  sign(objectKey: string, tenantId: string, ttlSeconds = 60): string {
    if (!objectKey.startsWith(`${tenantId}/`)) throw new Error('Artifact does not belong to tenant');
    if (ttlSeconds < 1 || ttlSeconds > 300) throw new Error('Invalid artifact URL lifetime');
    const expires = Date.now() + ttlSeconds * 1_000;
    const payload = `${tenantId}\n${objectKey}\n${expires}`;
    return Buffer.from(JSON.stringify({ tenantId, objectKey, expires, signature: this.mac(payload) })).toString('base64url');
  }

  async download(token: string, expectedTenantId: string): Promise<Uint8Array> {
    const claim = this.parseClaim(token);
    if (claim.tenantId !== expectedTenantId || !claim.objectKey.startsWith(`${expectedTenantId}/`) || claim.expires <= Date.now())
      throw new Error('Invalid artifact download token');
    const payload = `${claim.tenantId}\n${claim.objectKey}\n${claim.expires}`;
    const expected = Buffer.from(this.mac(payload));
    const actual = Buffer.from(claim.signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new Error('Invalid artifact download token');
    return readFile(this.pathFor(claim.objectKey));
  }

  private parseClaim(token: string): { tenantId: string; objectKey: string; expires: number; signature: string } {
    let value: unknown;
    try {
      value = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    } catch {
      throw new Error('Invalid artifact download token');
    }
    const claim = value as Record<string, unknown> | null;
    if (
      !claim ||
      typeof claim.tenantId !== 'string' ||
      typeof claim.objectKey !== 'string' ||
      typeof claim.expires !== 'number' ||
      typeof claim.signature !== 'string'
    )
      throw new Error('Invalid artifact download token');
    return { tenantId: claim.tenantId, objectKey: claim.objectKey, expires: claim.expires, signature: claim.signature };
  }

  async delete(objectKey: string, tenantId: string): Promise<void> {
    if (!objectKey.startsWith(`${tenantId}/`)) throw new Error('Artifact does not belong to tenant');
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
  private mac(payload: string) {
    return createHmac('sha256', this.signingKey).update(payload).digest('base64url');
  }
  private assertIdentity(value: string) {
    if (!/^[a-zA-Z0-9:_-]{1,128}$/.test(value)) throw new Error('Invalid artifact identity');
  }
}
