export interface FileBlobRef {
  objectKey: string;
  checksum: string;
  size: number;
}

export abstract class CloudProjectFileStorePort {
  abstract put(tenantId: string, projectId: string, bytes: Uint8Array): Promise<FileBlobRef>;
  abstract read(ref: FileBlobRef, tenantId: string): Promise<Uint8Array>;
  abstract delete(objectKey: string, tenantId: string): Promise<void>;
}
