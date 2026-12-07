export abstract class MarketplacePackageStorageContract {
  abstract createUploadUrl(objectKey: string, expiresInSeconds: number): Promise<string>;
  abstract createDownloadUrl(objectKey: string, expiresInSeconds: number): Promise<string>;
  abstract sha256(objectKey: string, maxBytes: number): Promise<{ digest: string; size: number; etag: string | null }>;
  abstract promote(sourceKey: string, destinationKey: string): Promise<void>;
  async readObject(_objectKey: string, _maxBytes: number): Promise<Uint8Array> {
    throw new Error('Marketplace package object reading is not configured');
  }
}
