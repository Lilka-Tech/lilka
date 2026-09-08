const labels: Record<string, string> = {
  disabled: 'Desligada',
  capturing: 'Capturando',
  paused: 'Pausada',
  waiting: 'Aguardando a próxima verificação',
  'permission-required': 'Aguardando permissão do sistema',
  unavailable: 'Indisponível neste momento',
  error: 'Erro de captura ou entrega',
};

export function historyCaptureStatusLabel(state: string | null | undefined): string {
  if (!state) return 'Aguardando informação do dispositivo';
  return Object.prototype.hasOwnProperty.call(labels, state) ? labels[state]! : 'Estado de captura não reconhecido';
}
