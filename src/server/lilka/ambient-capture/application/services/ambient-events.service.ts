import { Injectable } from '@nestjs/common';

export type AmbientSseEvent =
  | {
      type: 'ambient.state';
      state: 'idle' | 'dictating' | 'processing' | 'annotating' | 'meeting_offer' | 'meeting_recording' | 'save_destination' | 'result_toast' | 'error_toast';
      detail?: Record<string, unknown>;
    }
  | {
      type: 'dictation.completed';
      id: string;
      text: string;
      rawText: string;
      cleanupProfile: string;
      cleanupLatencyMs: number | null;
      pasted: boolean;
    }
  | {
      type: 'capture.completed';
      id: string;
      title: string;
      bundlePath: string;
      clipboardPrompt: string;
      copiedToClipboard: boolean;
      keyframeCount: number;
      hasImageAnalysis: boolean;
      hasVideoAnalysis: boolean;
    }
  | {
      type: 'capture.updated';
      id: string;
      hasImageAnalysis: boolean;
      hasVideoAnalysis: boolean;
    }
  | {
      type: 'meeting.offer';
      offer: {
        offerId: string;
        providerKey: string;
        sourceLabel: string;
        bundleId: string;
        appName: string;
        pid: number;
        browserUrl?: string | null;
        windowTitle?: string | null;
        detectedAtMs: number;
      };
    }
  | { type: 'meeting.offer_withdrawn'; offerId: string }
  | { type: 'meeting.call_ended'; providerKey: string; sourceLabel: string }
  | {
      type: 'meeting.started';
      sessionId: string;
      projectId: string | null;
      scopeLabel: string;
      automatic?: boolean;
    }
  | {
      type: 'meeting.finished';
      recordingId: string;
      projectId: string | null;
      name: string;
      bundleDir: string;
      clipboardPrompt: string;
    }
  | {
      type: 'handoff.state';
      sessionId: string;
      status: string;
      topologyId: string;
    };

type AmbientListener = (event: AmbientSseEvent) => void;

@Injectable()
export class AmbientEventsService {
  private readonly listeners = new Set<AmbientListener>();

  subscribe(listener: AmbientListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: AmbientSseEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Never allow a broken SSE client listener to affect other subscribers.
      }
    }
  }
}
