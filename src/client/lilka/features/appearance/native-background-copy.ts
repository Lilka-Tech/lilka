import { UI_LANGUAGE, type UiLanguage } from '@/client/lilka/i18n';

// Stable native preset identities. Custom and installed metadata remain user content.
const presets: Array<[string, string, string, string, string, string]> = [
  [
    'Sem efeito',
    'Mantém as superfícies originais do Lilka, sem camada decorativa.',
    'No effect',
    'Keeps the original Lilka surfaces without a decorative layer.',
    'Sin efecto',
    'Mantiene las superficies originales de Lilka sin una capa decorativa.',
  ],
  [
    'Grade técnica',
    'Grade regular e mais aberta para o workspace.',
    'Technical grid',
    'A wider regular grid for the workspace.',
    'Cuadrícula técnica',
    'Una cuadrícula regular más amplia para el espacio de trabajo.',
  ],
  ['Linhas', 'Linhas horizontais espaçadas.', 'Lines', 'Spaced horizontal lines.', 'Líneas', 'Líneas horizontales espaciadas.'],
];
export function nativeBackgroundCopy(item: { name: string; description: string | null; isBuiltin: boolean }, language: UiLanguage = UI_LANGUAGE) {
  const row = item.isBuiltin ? presets.find(([identity]) => identity === item.name) : undefined;
  if (!row) return { name: item.name, description: item.description };
  const offset = language === 'pt' ? 0 : language === 'es' ? 4 : 2;
  return { name: row[offset]!, description: row[offset + 1]! };
}
