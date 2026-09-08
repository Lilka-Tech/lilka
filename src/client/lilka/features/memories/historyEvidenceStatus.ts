const states: Record<string, { label: string; description: string }> = {
  available: { label: 'Disponível', description: 'A fonte está disponível para consulta autorizada.' },
  expired: { label: 'Expirada', description: 'O histórico bruto foi removido pela retenção. Chronicles e memórias derivados podem permanecer.' },
  deleted: { label: 'Excluída', description: 'A fonte foi excluída. Consulte a operação de exclusão para verificar derivados e cópias residuais.' },
  unavailable: { label: 'Indisponível', description: 'A evidência original não está disponível para consulta. Isso não comprova expiração nem apagamento dos derivados.' },
};

export function historyEvidenceStatus(state: string | null | undefined): { label: string; description: string } {
  return state && Object.prototype.hasOwnProperty.call(states, state) ? states[state]!
    : { label: 'Estado não confirmado', description: 'Não foi possível confirmar a disponibilidade da evidência.' };
}
