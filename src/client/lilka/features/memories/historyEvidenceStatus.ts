import { t as uiText } from '@/client/lilka/i18n';

const states: Record<string, { label: string; description: string }> = {
  available: { label: uiText('memories.available.86ba1a'), description: uiText('memories.the.source.is.available.for.authorized.queries.a1117e') },
  expired: { label: uiText('components.expired.a4b9ae'), description: uiText('memories.raw.history.was.removed.by.retention.derived.chronicles.and.6e69ae') },
  deleted: { label: uiText('memories.deleted.940b1c'), description: uiText('memories.the.source.was.deleted.check.the.deletion.operation.to.074b5e') },
  unavailable: {
    label: uiText('console.unavailable.3599af'),
    description: uiText('memories.original.evidence.is.unavailable.for.queries.this.does.not.ed3dc9'),
  },
};

export function historyEvidenceStatus(state: string | null | undefined): { label: string; description: string } {
  return state && Object.hasOwn(states, state)
    ? states[state]!
    : { label: uiText('memories.status.unconfirmed.e3de52'), description: uiText('memories.could.not.confirm.evidence.availability.3cc817') };
}
