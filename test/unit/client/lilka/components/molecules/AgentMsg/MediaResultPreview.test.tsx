import { describe, expect, it } from 'bun:test';
import { parseMediaRenderMarker } from '@/client/lilka/components/molecules/AgentMsg/MediaResultPreview';

describe('MediaResultPreview parser', () => {
  it('parses image, audio, and video __lilka_render media markers', () => {
    const raw = JSON.stringify({
      __lilka_render: 'media',
      kind: 'image',
      model: 'gpt-image-1',
      provider: 'openai',
      prompt: 'A neon fox',
      items: [
        {
          path: '/tmp/workspace/.lilka/generated/images/fox.png',
          relativePath: '.lilka/generated/images/fox.png',
          fileName: 'fox.png',
          mimeType: 'image/png',
          bytes: 2048,
        },
      ],
    });

    const parsed = parseMediaRenderMarker(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.kind).toBe('image');
    expect(parsed?.model).toBe('gpt-image-1');
    expect(parsed?.items).toHaveLength(1);
    expect(parsed?.items[0]?.fileName).toBe('fox.png');
  });

  it('ignores non-media or malformed outputs safely', () => {
    expect(parseMediaRenderMarker('plain text')).toBeNull();
    expect(parseMediaRenderMarker('{"__lilka_render":"html","html":"<p/>"}')).toBeNull();
    expect(parseMediaRenderMarker('{"__lilka_render":"media","kind":"image","items":[]}')).toBeNull();
  });
});
