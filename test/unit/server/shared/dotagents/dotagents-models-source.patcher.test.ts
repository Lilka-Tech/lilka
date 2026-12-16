import { describe, expect, it } from 'bun:test';
import { cleanDotAgentsModelsConfig, patchDotAgentsModelsInSource } from '@/server/shared/dotagents/dotagents-models-source.patcher';

describe('dotagents-models-source.patcher', () => {
  it('cleans inherit/default/empty values while preserving explicit multimodal slots', () => {
    const cleaned = cleanDotAgentsModelsConfig({
      model: 'inherit',
      support: 'default',
      decisions: 'typesafe/jev-latest',
      image: 'google/gemini-2.5-flash-image',
      video: 'google/veo-3.0-generate-preview',
      audio: 'disabled',
      vision: '   ',
    });

    expect(cleaned).toEqual({
      decisions: 'typesafe/jev-latest',
      image: 'google/gemini-2.5-flash-image',
      audio: 'disabled',
      video: 'google/veo-3.0-generate-preview',
    });
  });

  it('inserts, updates, and removes models block inside defineTool and defineToolPack', () => {
    const toolSrc = `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'generate_image',
  description: 'Gen',
  input: z.object({ prompt: z.string() }),
  async execute(input, ctx) {
    return ctx.image?.generate({ prompt: input.prompt });
  },
});
`;
    const inserted = patchDotAgentsModelsInSource(toolSrc, 'defineTool', {
      image: 'openai/gpt-image-1',
      vision: 'google/gemini-2.5-flash',
    });
    expect(inserted).toContain('models: {');
    expect(inserted).toContain('image: "openai/gpt-image-1"');
    expect(inserted).toContain('vision: "google/gemini-2.5-flash"');
    expect(inserted).toContain('async execute(input, ctx)');

    const updated = patchDotAgentsModelsInSource(inserted!, 'defineTool', {
      image: 'google/imagen-3.0-generate-002',
    });
    expect(updated).toContain('image: "google/imagen-3.0-generate-002"');
    expect(updated).not.toContain('gpt-image-1');

    const removed = patchDotAgentsModelsInSource(updated!, 'defineTool', null);
    expect(removed).not.toContain('models: {');
    expect(removed).toContain("name: 'generate_image'");

    const packSrc = `import { defineToolPack } from '@dotagents/sdk';
export default defineToolPack({
  name: 'media-image',
  description: 'Image tools',
  tools: [],
});
`;
    const patchedPack = patchDotAgentsModelsInSource(packSrc, 'defineToolPack', { image: 'openai/gpt-image-1' });
    expect(patchedPack).toContain('image: "openai/gpt-image-1"');
    expect(patchedPack).toContain('tools: []');
  });
});
