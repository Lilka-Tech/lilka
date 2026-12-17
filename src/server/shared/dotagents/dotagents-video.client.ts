import type { experimental_generateVideo } from 'ai';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { DotAgentsGeneratedMediaAsset, DotAgentsGenerateVideoRequest, DotAgentsGenerateVideoResult, DotAgentsVideoClient } from '@/shared/dotagents-sdk';
import { combineAbortSignals, type DotAgentsMediaIoPolicy, readValidatedMediaFile, saveGeneratedMediaFile } from './dotagents-media-storage.helper';

type DotAgentsAiVideoModel = Parameters<typeof experimental_generateVideo>[0]['model'];

export interface CreateDotAgentsVideoClientInput {
  readonly id: string;
  readonly modelName: string;
  readonly provider: string;
  readonly getVideoModel: () => Promise<DotAgentsAiVideoModel | null>;
  readonly mediaPolicy: DotAgentsMediaIoPolicy;
  readonly defaultSignal?: AbortSignal;
}

type RawGeneratedVideo = { readonly uint8Array?: Uint8Array; readonly base64: string; readonly mediaType?: string };

async function persistGeneratedVideos(
  rawVideos: readonly RawGeneratedVideo[],
  promptText: string,
  request: DotAgentsGenerateVideoRequest,
  policy: DotAgentsMediaIoPolicy,
): Promise<DotAgentsGeneratedMediaAsset[]> {
  const saved: DotAgentsGeneratedMediaAsset[] = [];
  for (let index = 0; index < rawVideos.length; index += 1) {
    const video = rawVideos[index];
    const bytes = video.uint8Array ?? Uint8Array.from(Buffer.from(video.base64, 'base64'));
    saved.push(
      await saveGeneratedMediaFile({
        bytes,
        mimeType: video.mediaType || 'video/mp4',
        kind: 'video',
        promptHint: promptText || 'video',
        index,
        total: rawVideos.length,
        outputPath: request.outputPath,
        policy,
        ...(request.durationSeconds !== undefined ? { durationSeconds: request.durationSeconds } : {}),
      }),
    );
  }
  return saved;
}

/**
 * Runtime-agnostic video generation client supporting text-to-video and
 * image-to-video via AI SDK v6 `experimental_generateVideo` (Google Veo,
 * xAI, Replicate).
 */
export function createDotAgentsVideoClient(input: CreateDotAgentsVideoClientInput): DotAgentsVideoClient {
  return {
    id: input.id,
    provider: input.provider,

    async generate(request: DotAgentsGenerateVideoRequest): Promise<DotAgentsGenerateVideoResult> {
      const promptText = request.prompt.trim();
      if (!promptText && !request.referenceImagePath) {
        throw new Error('DOTAGENTS_VIDEO_PROMPT_REQUIRED: Provide a non-empty prompt or referenceImagePath to generate a video.');
      }

      const videoModel = await input.getVideoModel();
      if (!videoModel) {
        throw new Error(
          `DOTAGENTS_VIDEO_PROVIDER_UNSUPPORTED: Provider "${input.provider}" does not currently expose a native VideoModel for "${input.modelName}". Configure a Google (Veo), xAI, or Replicate video model in Console › Models.`,
        );
      }

      const sdk = await loadAiRuntime();
      const abortSignal = combineAbortSignals(request.signal, input.defaultSignal);
      const refImage = request.referenceImagePath ? await readValidatedMediaFile(request.referenceImagePath, input.mediaPolicy, 'image/png') : null;
      const sdkPrompt = refImage ? { image: refImage.bytes, ...(promptText ? { text: promptText } : {}) } : promptText;

      const response = await sdk.experimental_generateVideo({
        model: videoModel,
        prompt: sdkPrompt,
        ...(request.n !== undefined ? { n: request.n } : {}),
        ...(request.aspectRatio ? { aspectRatio: request.aspectRatio } : {}),
        ...(request.resolution ? { resolution: request.resolution } : {}),
        ...(request.durationSeconds !== undefined ? { duration: request.durationSeconds } : {}),
        ...(request.fps !== undefined ? { fps: request.fps } : {}),
        ...(request.seed !== undefined ? { seed: request.seed } : {}),
        ...(abortSignal ? { abortSignal } : {}),
      });

      const rawVideos = response.videos ?? [];
      if (rawVideos.length === 0) {
        throw new Error('DOTAGENTS_VIDEO_EMPTY_RESULT: The video model returned no generated videos.');
      }

      const videos = await persistGeneratedVideos(rawVideos, promptText, request, input.mediaPolicy);
      return { videos, model: input.modelName, provider: input.provider };
    },
  };
}
