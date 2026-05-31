import { ForbiddenException } from '@nestjs/common';

export type CatalogDownloadAccessInput = {
  publisherId: string | null;
  status: string;
  price: number;
  userId: string | null;
  hasEntitlement?: boolean;
};

export function assertCatalogDownloadAllowed(input: CatalogDownloadAccessInput): void {
  const isOwner = input.publisherId !== null && input.publisherId === input.userId;
  if (input.status !== 'published' && !isOwner) throw new ForbiddenException('Not available');
  if (input.price > 0 && !isOwner && !input.hasEntitlement) throw new ForbiddenException('Purchase required');
}
