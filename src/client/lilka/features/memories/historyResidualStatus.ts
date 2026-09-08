/** Positive residue evidence must not be rendered as merely uninspected. */
export function historyResidualStatus(state: 'not-inspected' | 'present' | 'absent'): string {
  switch (state) {
    case 'present':
      return 'Cópias residuais confirmadas; apagamento físico pendente';
    case 'absent':
      return 'Resíduos verificados ausentes neste provedor';
    case 'not-inspected':
      return 'Cópias residuais ainda não verificadas';
  }
}
