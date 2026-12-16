import { describe, expect, it } from 'bun:test';
import { classifyModelInteractionKind, classifyModelProfile } from '@/server/lilka/models/domain/services/model-kind-classifier';

describe('model-kind-classifier', () => {
  it('classifies dedicated image, audio TTS, and video generation models as media with proper modalities', () => {
    const dalle = classifyModelProfile('dall-e-3', 'openai');
    expect(dalle.interactionKind).toBe('media');
    expect(dalle.outputModalities).toEqual(['image']);
    expect(dalle.supportsTools).toBe(false);

    const gptImage = classifyModelProfile('gpt-image-1', 'openai');
    expect(gptImage.interactionKind).toBe('media');
    expect(gptImage.inputModalities).toEqual(['text', 'image']);
    expect(gptImage.outputModalities).toEqual(['image']);

    const tts = classifyModelProfile('gpt-4o-mini-tts', 'openai');
    expect(tts.interactionKind).toBe('media');
    expect(tts.outputModalities).toEqual(['audio']);

    const veo = classifyModelProfile('veo-3.0-generate-preview', 'google');
    expect(veo.interactionKind).toBe('media');
    expect(veo.inputModalities).toEqual(['text', 'image']);
    expect(veo.outputModalities).toEqual(['video']);
  });

  it('classifies hybrid text+image and omni input models as generative with multiple modalities', () => {
    const geminiImage = classifyModelProfile('gemini-2.5-flash-image-preview', 'google');
    expect(geminiImage.interactionKind).toBe('generative');
    expect(geminiImage.inputModalities).toContain('image');
    expect(geminiImage.outputModalities).toEqual(['text', 'image']);

    const geminiOmni = classifyModelProfile('gemini-2.5-pro', 'google');
    expect(geminiOmni.interactionKind).toBe('generative');
    expect(geminiOmni.inputModalities).toEqual(['text', 'image', 'audio', 'video', 'file']);
    expect(geminiOmni.outputModalities).toEqual(['text']);

    const qwenAudio = classifyModelProfile('qwen2.5-omni-7b', 'openrouter');
    expect(qwenAudio.interactionKind).toBe('generative');
    expect(qwenAudio.inputModalities).toContain('audio');
    expect(qwenAudio.outputModalities).toEqual(['text', 'audio']);
  });

  it('preserves choice, transcription, and embedding classification', () => {
    expect(classifyModelInteractionKind('jev-latest', 'typesafe')).toBe('choice');
    expect(classifyModelInteractionKind('whisper-1', 'openai')).toBe('transcription');
    expect(classifyModelInteractionKind('base', 'whisper-local')).toBe('transcription');
    expect(classifyModelInteractionKind('nomic-embed-text', 'ollama')).toBe('embedding');
  });
});
