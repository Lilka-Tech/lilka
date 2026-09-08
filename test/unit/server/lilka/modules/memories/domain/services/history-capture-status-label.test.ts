import { expect, it } from 'bun:test';
import { historyCaptureStatusLabel } from '@/client/lilka/features/memories/historyCaptureStatus';

it('distinguishes inactive, missing, unknown and failed capture status', () => {
  expect(historyCaptureStatusLabel('capturing')).toBe('Capturando');
  expect(historyCaptureStatusLabel('disabled')).toBe('Desligada');
  expect(historyCaptureStatusLabel('permission-required')).toBe('Aguardando permissão do sistema');
  expect(historyCaptureStatusLabel(null)).toBe('Aguardando informação do dispositivo');
  expect(historyCaptureStatusLabel('error')).toBe('Erro de captura ou entrega');
  expect(historyCaptureStatusLabel('unknown-native-state')).toBe('Estado de captura não reconhecido');
  expect(historyCaptureStatusLabel('constructor')).toBe('Estado de captura não reconhecido');
});
