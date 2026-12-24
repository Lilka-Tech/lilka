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

  it('distinguishes text-to-audio, text-to-speech, and dedicated image-to-text pipeline tags', () => {
    const musicGen = classifyModelProfile('facebook/musicgen-small', 'huggingface');
    expect(musicGen.interactionKind).toBe('media');
    expect(musicGen.outputModalities).toEqual(['audio']);
    expect(musicGen.pipelineTag).toBe('text-to-audio');

    const tts = classifyModelProfile('tts-1', 'openai');
    expect(tts.pipelineTag).toBe('text-to-speech');

    const florence = classifyModelProfile('microsoft/florence-2-large', 'huggingface');
    expect(florence.interactionKind).toBe('generative');
    expect(florence.inputModalities).toEqual(['image']);
    expect(florence.outputModalities).toEqual(['text']);
    expect(florence.pipelineTag).toBe('image-to-text');
  });

  it('classifies gemini-live, native-audio, qwen-omni, and gpt-realtime models accurately with any-to-any pipelineTag for omnimodal inputs', () => {
    const geminiLive = classifyModelProfile('gemini-live-2.5-flash-preview', 'google');
    expect(geminiLive.interactionKind).toBe('generative');
    expect(geminiLive.inputModalities).toEqual(['text', 'image', 'audio', 'video']);
    expect(geminiLive.outputModalities).toEqual(['text', 'audio']);
    expect(geminiLive.pipelineTag).toBe('any-to-any');

    const geminiFlashLive = classifyModelProfile('gemini-2.0-flash-live-001', 'google');
    expect(geminiFlashLive.interactionKind).toBe('generative');
    expect(geminiFlashLive.inputModalities).toEqual(['text', 'image', 'audio', 'video']);
    expect(geminiFlashLive.outputModalities).toEqual(['text', 'audio']);
    expect(geminiFlashLive.pipelineTag).toBe('any-to-any');

    const geminiNativeAudio = classifyModelProfile('gemini-2.5-flash-native-audio-preview', 'google');
    expect(geminiNativeAudio.interactionKind).toBe('generative');
    expect(geminiNativeAudio.inputModalities).toEqual(['text', 'image', 'audio', 'video']);
    expect(geminiNativeAudio.outputModalities).toEqual(['text', 'audio']);
    expect(geminiNativeAudio.pipelineTag).toBe('any-to-any');

    const qwenOmni = classifyModelProfile('Qwen/Qwen3-Omni-30B-A3B-Instruct', 'huggingface');
    expect(qwenOmni.interactionKind).toBe('generative');
    expect(qwenOmni.inputModalities).toEqual(['text', 'image', 'audio', 'video']);
    expect(qwenOmni.outputModalities).toEqual(['text', 'audio']);
    expect(qwenOmni.pipelineTag).toBe('any-to-any');

    const gptRealtime = classifyModelProfile('gpt-realtime', 'openai');
    expect(gptRealtime.interactionKind).toBe('generative');
    expect(gptRealtime.inputModalities).toEqual(['text', 'audio']);
    expect(gptRealtime.outputModalities).toEqual(['text', 'audio']);
    expect(gptRealtime.pipelineTag).toBeUndefined();
  });
});
