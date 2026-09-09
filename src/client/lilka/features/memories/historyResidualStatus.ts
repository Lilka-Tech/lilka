import { t as uiText } from '@/client/lilka/i18n';
/** Positive residue evidence must not be rendered as merely uninspected. */
export function historyResidualStatus(state: 'not-inspected' | 'present' | 'absent'): string {
  switch (state) {
    case 'present':
      return uiText('memories.residual.copies.confirmed.physical.erasure.pending.b0b827');
    case 'absent':
      return uiText('memories.no.residue.found.in.this.provider.e51035');
    case 'not-inspected':
      return uiText('memories.residual.copies.not.yet.verified.510d5b');
  }
}
