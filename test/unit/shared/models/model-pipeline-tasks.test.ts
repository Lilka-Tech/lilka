import { describe, expect, it } from 'bun:test';
import { CAPABILITY_MODEL_SLOTS, SLOT_REQUIRED_CAPABILITY } from '@/shared/models/capability-defaults.schema';
import { modelHasCapability, modelSupportsTextChat } from '@/shared/models/model-capabilities';
import {
  hfPipelineTagToProfile,
  listDisplayPipelineTasks,
  listSlotRelatedTools,
  modelMatchesPipelineTask,
  normalizePipelineTag,
  resolveModelPipelineTasks,
  SLOT_PIPELINE_TASKS,
  SLOT_PRIMARY_PACK,
  TOOL_CAPABILITY_REQUIREMENTS,
} from '@/shared/models/model-pipeline-tasks';

describe('model-pipeline-tasks', () => {
  it('derives HF-style pipeline tasks from input/output modalities', () => {
    const vlm = { interactionKind: 'generative', inputModalities: ['text', 'image'], outputModalities: ['text'] };
    expect(resolveModelPipelineTasks(vlm)).toEqual(['text-generation', 'image-text-to-text', 'image-to-text']);
    expect(listDisplayPipelineTasks(vlm)).toEqual(['image-text-to-text']);

    const omni = { interactionKind: 'generative', inputModalities: ['text', 'image', 'audio', 'video'], outputModalities: ['text'] };
    expect(resolveModelPipelineTasks(omni)).toContain('any-to-any');
    expect(resolveModelPipelineTasks(omni)).toContain('image-text-to-text');
    expect(resolveModelPipelineTasks(omni)).toContain('audio-text-to-text');
    expect(resolveModelPipelineTasks(omni)).toContain('video-text-to-text');
    expect(listDisplayPipelineTasks(omni)[0]).toBe('any-to-any');

    const hybridImage = { interactionKind: 'generative', inputModalities: ['text', 'image'], outputModalities: ['text', 'image'] };
    expect(resolveModelPipelineTasks(hybridImage)).toContain('text-to-image');
    expect(resolveModelPipelineTasks(hybridImage)).toContain('image-to-image');
    expect(resolveModelPipelineTasks(hybridImage)).toContain('image-text-to-text');
    expect(resolveModelPipelineTasks(hybridImage)).toContain('any-to-any');
  });

  it('distinguishes text-to-speech vs text-to-audio and dedicated image-to-text', () => {
    const tts = { name: 'tts-1', interactionKind: 'media', inputModalities: ['text'], outputModalities: ['audio'] };
    expect(resolveModelPipelineTasks(tts)).toEqual(['text-to-speech']);

    const musicGenByName = { name: 'facebook/musicgen-small', interactionKind: 'media', inputModalities: ['text'], outputModalities: ['audio'] };
    expect(resolveModelPipelineTasks(musicGenByName)).toEqual(['text-to-audio']);

    const musicGenByTag = {
      name: 'custom-sound-model',
      interactionKind: 'media',
      inputModalities: ['text'],
      outputModalities: ['audio'],
      pipelineTag: 'text-to-audio',
    };
    expect(resolveModelPipelineTasks(musicGenByTag)).toEqual(['text-to-audio']);

    const ocr = { name: 'microsoft/florence-2-large', interactionKind: 'generative', inputModalities: ['image'], outputModalities: ['text'] };
    expect(resolveModelPipelineTasks(ocr)).toEqual(['image-to-text']);
    expect(listDisplayPipelineTasks(ocr)).toEqual(['image-to-text']);
  });

  it('maps Hugging Face pipeline_tag values and synonyms into canonical Lilka profiles', () => {
    expect(normalizePipelineTag('Visual_Question_Answering')).toBe('image-text-to-text');
    expect(normalizePipelineTag('sentence-similarity')).toBe('feature-extraction');
    expect(normalizePipelineTag('unknown-task')).toBeNull();

    const imgToText = hfPipelineTagToProfile('image-to-text');
    expect(imgToText).toMatchObject({
      pipelineTag: 'image-to-text',
      interactionKind: 'generative',
      inputModalities: ['image'],
      outputModalities: ['text'],
    });

    const tti = hfPipelineTagToProfile('text-to-image');
    expect(tti).toMatchObject({
      pipelineTag: 'text-to-image',
      interactionKind: 'media',
      inputModalities: ['text'],
      outputModalities: ['image'],
      supportsTools: false,
    });

    const asr = hfPipelineTagToProfile('automatic-speech-recognition');
    expect(asr).toMatchObject({
      pipelineTag: 'automatic-speech-recognition',
      interactionKind: 'transcription',
      inputModalities: ['audio'],
      outputModalities: ['text', 'transcription'],
    });
  });

  it('matches tasks accurately and links every new media tool to its canonical slot and tasks', () => {
    const model = { interactionKind: 'media', inputModalities: ['text', 'image'], outputModalities: ['video'] };
    expect(modelMatchesPipelineTask(model, 'text-to-video')).toBe(true);
    expect(modelMatchesPipelineTask(model, 'image-to-video')).toBe(true);
    expect(modelMatchesPipelineTask(model, 'text-to-image')).toBe(false);

    expect(TOOL_CAPABILITY_REQUIREMENTS.describe_image).toMatchObject({
      packSlug: 'media-image',
      slot: 'imageInput',
      pipelineTasks: ['image-to-text', 'image-text-to-text'],
      supportsActiveModelFallback: true,
    });
    expect(TOOL_CAPABILITY_REQUIREMENTS.generate_audio).toMatchObject({
      packSlug: 'media-audio',
      slot: 'audioGeneration',
      pipelineTasks: ['text-to-audio'],
    });

    expect(SLOT_PIPELINE_TASKS.audioGeneration).toEqual(['text-to-speech', 'text-to-audio']);
    expect(listSlotRelatedTools('imageInput').map((t) => t.slug)).toEqual(['analyze_image', 'describe_image', 'compare_images']);
    expect(listSlotRelatedTools('audioGeneration').map((t) => t.slug)).toEqual(['generate_speech', 'generate_audio']);
  });

  it('maps the global live slot to Hugging Face any-to-any and resolves live/realtime/omni models', () => {
    expect(CAPABILITY_MODEL_SLOTS).toContain('live');
    expect(SLOT_REQUIRED_CAPABILITY.live).toBe('live');
    expect(SLOT_PIPELINE_TASKS.live).toEqual(['any-to-any']);
    expect(SLOT_PRIMARY_PACK.live).toBe('ai');

    const anyToAny = hfPipelineTagToProfile('any-to-any');
    expect(anyToAny).toMatchObject({
      pipelineTag: 'any-to-any',
      interactionKind: 'generative',
      inputModalities: ['text', 'image', 'audio', 'video'],
      outputModalities: ['text', 'audio'],
      supportsTools: true,
      supportsStreaming: true,
    });
    expect(modelSupportsTextChat(anyToAny!)).toBe(true);
    expect(modelHasCapability(anyToAny!, 'live')).toBe(true);

    const gptRealtime = {
      name: 'gpt-realtime',
      interactionKind: 'generative',
      inputModalities: ['text', 'audio'],
      outputModalities: ['text', 'audio'],
    };
    expect(modelHasCapability(gptRealtime, 'live')).toBe(true);
    expect(resolveModelPipelineTasks(gptRealtime)).toContain('any-to-any');
    expect(listDisplayPipelineTasks(gptRealtime)[0]).toBe('any-to-any');

    const geminiLive = {
      name: 'gemini-live-2.5-flash-preview',
      interactionKind: 'generative',
      inputModalities: ['text', 'image', 'audio', 'video'],
      outputModalities: ['text', 'audio'],
      pipelineTag: 'any-to-any',
    };
    expect(modelHasCapability(geminiLive, 'live')).toBe(true);
    expect(modelMatchesPipelineTask(geminiLive, 'any-to-any')).toBe(true);

    const qwenOmni = {
      name: 'Qwen/Qwen3-Omni-30B-A3B-Instruct',
      interactionKind: 'generative',
      inputModalities: ['text', 'image', 'audio', 'video'],
      outputModalities: ['text', 'audio'],
    };
    expect(modelHasCapability(qwenOmni, 'live')).toBe(true);
    expect(resolveModelPipelineTasks(qwenOmni)).toContain('any-to-any');
  });
});
