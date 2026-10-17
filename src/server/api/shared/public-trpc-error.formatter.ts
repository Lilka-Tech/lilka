import type { TRPCDefaultErrorShape } from '@trpc/server';
import { localizeServerError } from '@/server/shared/i18n/server-messages';

/** Error details from private evidence/providers never belong in a public API response. */
export function formatPublicApiTrpcError({ shape }: { shape: TRPCDefaultErrorShape }): TRPCDefaultErrorShape {
  const localized = localizeServerError(shape.data.code === 'INTERNAL_SERVER_ERROR' ? 'Internal server error' : shape.message);
  const { stack: _stack, ...publicData } = shape.data;
  return { ...shape, message: localized.message, data: { ...publicData, ...(localized.domainCode ? { domainCode: localized.domainCode } : {}) } };
}
