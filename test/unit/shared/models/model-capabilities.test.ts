import { describe, expect, it } from 'bun:test';
import {
  inferInteractionKindFromModalities,
  listModelCapabilities,
  modelHasCapability,
  modelMatchesCatalogCategory,
  modelSupportsTextChat,
  resolveModelCapabilities,
} from '@/shared/models/model-capabilities';

describe('model-capabilities', () => {
  it('places a hybrid text + image generation model in both text and image categories', () => {
    const hybrid = {
      interactionKind: 'generative',
      inputModalities: ['text', 'image'],
      outputModalities: ['text', 'image'],
    };

    const caps = resolveModelCapabilities(hybrid);
    expect(caps.has('text_generation')).toBe(true);
    expect(caps.has('image_input')).toBe(true);
    expect(caps.has('image_generation')).toBe(true);

    expect(modelMatchesCatalogCategory(hybrid, 'text')).toBe(true);
    expect(modelMatchesCatalogCategory(hybrid, 'image', 'all')).toBe(true);
    expect(modelMatchesCatalogCategory(hybrid, 'image', 'input')).toBe(true);
    expect(modelMatchesCatalogCategory(hybrid, 'image', 'generation')).toBe(true);
    expect(modelMatchesCatalogCategory(hybrid, 'audio')).toBe(false);
    expect(modelSupportsTextChat(hybrid)).toBe(true);
  });

  it('places an audio + image input + text output model in text, image input, and audio input categories', () => {
    const omni = {
      interactionKind: 'generative',
      inputModalities: ['text', 'image', 'audio', 'video'],
      outputModalities: ['text'],
    };

    expect(modelMatchesCatalogCategory(omni, 'text')).toBe(true);
    expect(modelMatchesCatalogCategory(omni, 'image', 'input')).toBe(true);
    expect(modelMatchesCatalogCategory(omni, 'image', 'generation')).toBe(false);
    expect(modelMatchesCatalogCategory(omni, 'audio', 'input')).toBe(true);
    expect(modelMatchesCatalogCategory(omni, 'audio', 'generation')).toBe(false);
    expect(modelMatchesCatalogCategory(omni, 'video', 'input')).toBe(true);
    expect(modelMatchesCatalogCategory(omni, 'video', 'generation')).toBe(false);
  });

  it('keeps dedicated media-only models out of text_generation', () => {
    const imageOnly = {
      interactionKind: 'media',
      inputModalities: ['text'],
      outputModalities: ['image'],
    };
    const ttsOnly = {
      interactionKind: 'media',
      inputModalities: ['text'],
      outputModalities: ['audio'],
    };
    const videoOnly = {
      interactionKind: 'media',
      inputModalities: ['text', 'image'],
      outputModalities: ['video'],
    };

    expect(modelSupportsTextChat(imageOnly)).toBe(false);
    expect(modelHasCapability(imageOnly, 'image_generation')).toBe(true);
    expect(modelMatchesCatalogCategory(imageOnly, 'text')).toBe(false);
    expect(modelMatchesCatalogCategory(imageOnly, 'image', 'generation')).toBe(true);

    expect(modelSupportsTextChat(ttsOnly)).toBe(false);
    expect(modelHasCapability(ttsOnly, 'audio_generation')).toBe(true);
    expect(modelMatchesCatalogCategory(ttsOnly, 'audio', 'generation')).toBe(true);

    expect(modelSupportsTextChat(videoOnly)).toBe(false);
    expect(modelHasCapability(videoOnly, 'video_generation')).toBe(true);
    expect(modelHasCapability(videoOnly, 'image_input')).toBe(true);
    expect(modelMatchesCatalogCategory(videoOnly, 'video', 'generation')).toBe(true);
  });

  it('preserves backwards compatibility for legacy generative models with empty modalities', () => {
    const legacy = { interactionKind: 'generative' };
    expect(listModelCapabilities(legacy)).toEqual(['text_generation']);
    expect(modelMatchesCatalogCategory(legacy, 'text')).toBe(true);
  });

  it('resolves choice, embedding, and transcription models accurately', () => {
    const jev = { interactionKind: 'choice', outputModalities: ['decision:choice', 'decision:noul', 'decision:score'] };
    const embed = { interactionKind: 'embedding', inputModalities: ['text'], outputModalities: ['embedding'] };
    const whisper = { interactionKind: 'transcription', inputModalities: ['audio'], outputModalities: ['text', 'transcription'] };

    expect(modelHasCapability(jev, 'decisions')).toBe(true);
    expect(modelHasCapability(jev, 'text_generation')).toBe(false);

    expect(modelHasCapability(embed, 'embeddings')).toBe(true);
    expect(modelHasCapability(embed, 'text_generation')).toBe(false);

    expect(modelHasCapability(whisper, 'transcription')).toBe(true);
    expect(modelHasCapability(whisper, 'audio_input')).toBe(true);
    expect(modelHasCapability(whisper, 'text_generation')).toBe(false);
  });

  it('infers canonical interactionKind from manually selected modalities', () => {
    expect(inferInteractionKindFromModalities(['text'], ['image'])).toBe('media');
    expect(inferInteractionKindFromModalities(['text', 'image'], ['text', 'image'])).toBe('generative');
    expect(inferInteractionKindFromModalities(['text'], ['audio'])).toBe('media');
    expect(inferInteractionKindFromModalities(['text'], ['video'])).toBe('media');
    expect(inferInteractionKindFromModalities(['text'], ['embedding'])).toBe('embedding');
    expect(inferInteractionKindFromModalities(['audio'], ['transcription'])).toBe('transcription');
    expect(inferInteractionKindFromModalities(['text'], ['decision:choice'])).toBe('choice');
  });

  it('grants live capability strictly for any-to-any, audio+visual->audio omni, and known realtime/live families', () => {
    expect(modelHasCapability({ pipelineTag: 'any-to-any', interactionKind: 'generative' }, 'live')).toBe(true);
    expect(
      modelHasCapability({ interactionKind: 'generative', inputModalities: ['text', 'image', 'audio'], outputModalities: ['text', 'audio'] }, 'live'),
    ).toBe(true);
    expect(
      modelHasCapability({ interactionKind: 'generative', inputModalities: ['text', 'video', 'audio'], outputModalities: ['text', 'audio'] }, 'live'),
    ).toBe(true);
    expect(modelHasCapability({ name: 'gemini-live-2.5-flash-preview', interactionKind: 'generative' }, 'live')).toBe(true);
    expect(modelHasCapability({ name: 'gemini-2.0-flash-live-001', interactionKind: 'generative' }, 'live')).toBe(true);
    expect(modelHasCapability({ name: 'gpt-realtime', interactionKind: 'generative' }, 'live')).toBe(true);
    expect(modelHasCapability({ name: 'Qwen/Qwen3-Omni-30B-A3B-Instruct', interactionKind: 'generative' }, 'live')).toBe(true);
    expect(modelHasCapability({ name: 'gemini-2.5-flash-native-audio-preview', interactionKind: 'generative' }, 'live')).toBe(true);

    // Regular text-output multimodal LLMs, :batch variants, choice routers, and media models must NOT be flagged live
    expect(modelHasCapability({ name: 'gpt-4o', interactionKind: 'generative', inputModalities: ['text', 'image'], outputModalities: ['text'] }, 'live')).toBe(
      false,
    );
    expect(
      modelHasCapability(
        {
          name: 'google/gemini-2.5-flash-lite',
          interactionKind: 'generative',
          inputModalities: ['text', 'image', 'audio', 'video'],
          outputModalities: ['text'],
        },
        'live',
      ),
    ).toBe(false);
    expect(
      modelHasCapability(
        {
          name: 'openai/gpt-6.3-astra:batch',
          interactionKind: 'generative',
          inputModalities: ['text', 'image', 'audio'],
          outputModalities: ['text', 'audio'],
        },
        'live',
      ),
    ).toBe(false);
    expect(
      modelHasCapability(
        {
          name: 'typesafe/jev-router',
          interactionKind: 'choice',
          inputModalities: ['text', 'image', 'audio', 'video'],
          outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
        },
        'live',
      ),
    ).toBe(false);
    expect(modelHasCapability({ name: 'typesafe/jev-router', interactionKind: 'choice', inputModalities: ['text', 'image'] }, 'image_input')).toBe(false);
    expect(
      modelHasCapability(
        { name: 'google/lyria-3-pro-preview', interactionKind: 'media', inputModalities: ['text', 'image'], outputModalities: ['text', 'audio'] },
        'text_generation',
      ),
    ).toBe(false);
    expect(
      modelHasCapability({ name: 'whisper-1', interactionKind: 'transcription', inputModalities: ['audio'], outputModalities: ['transcription'] }, 'live'),
    ).toBe(false);
  });
});
