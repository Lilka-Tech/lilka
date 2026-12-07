import { createHash } from 'node:crypto';
import { CopyObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { MarketplacePackageStorageContract } from '../domain/contracts/marketplace-package-storage.contract';

@Injectable()
export class S3MarketplacePackageStorageAdapter extends MarketplacePackageStorageContract {
  private readonly bucket = process.env.MARKETPLACE_PACKAGE_BUCKET ?? '';
  private readonly client = new S3Client({
    region: process.env.MARKETPLACE_PACKAGE_REGION ?? 'auto',
    endpoint: process.env.MARKETPLACE_PACKAGE_ENDPOINT,
    forcePathStyle: process.env.MARKETPLACE_PACKAGE_FORCE_PATH_STYLE === 'true',
    credentials: process.env.MARKETPLACE_PACKAGE_ACCESS_KEY_ID
      ? { accessKeyId: process.env.MARKETPLACE_PACKAGE_ACCESS_KEY_ID, secretAccessKey: process.env.MARKETPLACE_PACKAGE_SECRET_ACCESS_KEY ?? '' }
      : undefined,
  });

  private configured(): void {
    if (!this.bucket) throw new Error('MARKETPLACE_PACKAGE_BUCKET is required');
  }
  async createUploadUrl(objectKey: string, expiresInSeconds: number): Promise<string> {
    this.configured();
    return getSignedUrl(this.client, new PutObjectCommand({ Bucket: this.bucket, Key: objectKey }), { expiresIn: expiresInSeconds });
  }
  async createDownloadUrl(objectKey: string, expiresInSeconds: number): Promise<string> {
    this.configured();
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: objectKey }), { expiresIn: expiresInSeconds });
  }
  async sha256(objectKey: string, maxBytes: number): Promise<{ digest: string; size: number; etag: string | null }> {
    this.configured();
    const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: objectKey }));
    const size = Number(head.ContentLength ?? 0);
    if (!Number.isSafeInteger(size) || size <= 0 || size > maxBytes) throw new Error(`Package size must be between 1 and ${maxBytes} bytes`);
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: objectKey }));
    if (!response.Body) throw new Error('Package object has no body');
    const hash = createHash('sha256');
    let read = 0;
    for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
      read += chunk.byteLength;
      if (read > maxBytes) throw new Error('Package exceeded the maximum size while streaming');
      hash.update(chunk);
    }
    if (read !== size) throw new Error('Package size changed during validation');
    return { digest: hash.digest('hex'), size, etag: head.ETag?.replaceAll('"', '') ?? null };
  }
  async promote(sourceKey: string, destinationKey: string): Promise<void> {
    this.configured();
    await this.client.send(
      new CopyObjectCommand({
        Bucket: this.bucket,
        Key: destinationKey,
        CopySource: `${this.bucket}/${encodeURIComponent(sourceKey).replaceAll('%2F', '/')}`,
        MetadataDirective: 'COPY',
      }),
    );
  }
  async readObject(objectKey: string, maxBytes: number): Promise<Uint8Array> {
    this.configured();
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: objectKey }));
    if (!response.Body) throw new Error('Package object has no body');
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
      total += chunk.byteLength;
      if (total > maxBytes) throw new Error('Package exceeded maximum size');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
}
