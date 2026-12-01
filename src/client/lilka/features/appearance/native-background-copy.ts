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
    'O meu passado',
    'Fundo pessoal padrão do Lilka — pontos sutis nas cores do tema ativo.',
    'My background',
    'Default personal background with subtle dots in the active theme colors.',
    'Mi fondo',
    'Fondo personal predeterminado con puntos sutiles en los colores del tema activo.',
  ],
  ['Pontos sutis', 'Uma malha discreta de pontos.', 'Subtle dots', 'A subtle grid of dots.', 'Puntos sutiles', 'Una cuadrícula discreta de puntos.'],
  [
    'Grade técnica',
    'Grade regular para o workspace.',
    'Technical grid',
    'A regular grid for the workspace.',
    'Cuadrícula técnica',
    'Una cuadrícula regular para el espacio de trabajo.',
  ],
  ['Linhas', 'Linhas horizontais suaves.', 'Lines', 'Soft horizontal lines.', 'Líneas', 'Líneas horizontales suaves.'],
  ['Noise', 'Textura granular de baixa intensidade.', 'Noise', 'A low intensity grain texture.', 'Ruido', 'Una textura granular de baja intensidad.'],
  [
    'Aurora (React Bits)',
    'Faixas WebGL suaves do catálogo React Bits.',
    'Aurora (React Bits)',
    'Soft WebGL bands from the React Bits catalog.',
    'Aurora (React Bits)',
    'Bandas WebGL suaves del catálogo React Bits.',
  ],
  [
    'Soft Aurora (React Bits)',
    'Aurora mais difusa, reage ao ponteiro.',
    'Soft Aurora (React Bits)',
    'A diffuse aurora that reacts to the pointer.',
    'Aurora suave (React Bits)',
    'Una aurora difusa que reacciona al puntero.',
  ],
  [
    'Partículas WebGL (React Bits)',
    'Campo de partículas 3D leve com hover opcional.',
    'WebGL particles (React Bits)',
    'A lightweight 3D particle field with optional hover response.',
    'Partículas WebGL (React Bits)',
    'Un campo ligero de partículas 3D con respuesta opcional al puntero.',
  ],
  [
    'Plasma (React Bits)',
    'Plasma fluido com brilho reativo.',
    'Plasma (React Bits)',
    'Fluid plasma with reactive glow.',
    'Plasma (React Bits)',
    'Plasma fluido con brillo reactivo.',
  ],
  [
    'Grainient (React Bits)',
    'Gradiente granulado em movimento lento.',
    'Grainient (React Bits)',
    'A slowly moving grainy gradient.',
    'Grainient (React Bits)',
    'Un gradiente granulado en movimiento lento.',
  ],
  [
    'Raios (React Bits)',
    'Feixes de luz volumétricos a partir do topo.',
    'Light rays (React Bits)',
    'Volumetric light beams from the top.',
    'Rayos (React Bits)',
    'Haces de luz volumétricos desde arriba.',
  ],
  [
    'Ondas (React Bits)',
    'Linhas onduladas em canvas 2D.',
    'Waves (React Bits)',
    'Wavy lines on a 2D canvas.',
    'Ondas (React Bits)',
    'Líneas onduladas en un lienzo 2D.',
  ],
  [
    'Threads (React Bits)',
    'Fios luminosos WebGL; segue o mouse quando reativo.',
    'Threads (React Bits)',
    'Luminous WebGL threads that follow the pointer when reactive.',
    'Hilos (React Bits)',
    'Hilos luminosos WebGL que siguen al puntero en modo reactivo.',
  ],
];
export function nativeBackgroundCopy(item: { name: string; description: string | null; isBuiltin: boolean }, language: UiLanguage = UI_LANGUAGE) {
  const row = item.isBuiltin ? presets.find(([identity]) => identity === item.name) : undefined;
  if (!row) return { name: item.name, description: item.description };
  if (row[0].includes('(React Bits)')) {
    const offset = language === 'pt' ? 0 : language === 'es' ? 4 : 2;
    return {
      name: row[offset]!.replace(' (React Bits)', '').replace('WebGL ', ''),
      description:
        language === 'pt'
          ? 'Fundo decorativo estático nas cores do tema.'
          : language === 'es'
            ? 'Fondo decorativo estático con los colores del tema.'
            : 'Static decorative background using the theme colors.',
    };
  }
  const offset = language === 'pt' ? 0 : language === 'es' ? 4 : 2;
  return { name: row[offset]!, description: row[offset + 1]! };
}
