import { ConflictException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { serverMessage } from '@/server/shared/i18n/server-messages';

/** Preserve the domain's dependency diagnosis at the tRPC deletion boundary. */
export function throwResourceDeletionError(error: unknown): never {
  if (error instanceof ConflictException) {
    const response = error.getResponse();
    if (
      typeof response === 'object' &&
      'code' in response &&
      response.code === 'RESOURCE_IN_USE' &&
      'references' in response &&
      Array.isArray(response.references)
    ) {
      const labels: Record<string, string> = { step: 'passo', task: 'task', trigger: 'trigger', 'trigger-source': 'trigger de origem' };
      const references = response.references.slice(0, 20).map((reference: { type?: string; id?: string; name?: string }) => {
        const kind = labels[reference.type ?? ''] ?? 'recurso';
        return `${kind} ${reference.name ? `"${reference.name}" ` : ''}(${reference.id ?? 'sem identificação'})`;
      });
      const remaining = response.references.length - references.length;
      throw new TRPCError({
        code: 'CONFLICT',
        message: serverMessage('errors.trpc.cannotDeleteUsedByRemoveTheLinks', [
          references.join('; '),
          remaining > 0 ? `; e mais ${remaining} dependências` : '',
        ]),
        cause: error,
      });
    }
  }
  throw error;
}
