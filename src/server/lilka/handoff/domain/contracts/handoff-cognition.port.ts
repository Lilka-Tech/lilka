import type { DotAgentsAudioClient, DotAgentsDecisionsClient, DotAgentsEmbeddingsClient, DotAgentsModelClient } from '@/shared/dotagents-sdk';
import type { CapabilityModelSlot } from '@/shared/models/capability-defaults.schema';
import type {
  HandoffAction,
  HandoffLiveProtocol,
  HandoffOutputMode,
  HandoffPieceId,
  HandoffPlaybookStep,
  HandoffTopologySummary,
} from '@/shared/models/handoff.schema';
import type { ModelCapability } from '@/shared/models/model-capabilities';
import type { DesktopAppInfo, DesktopAxElement, DesktopControlPort } from './desktop-control.port';

export interface ResolvedGlobalTextClient {
  readonly client: DotAgentsModelClient;
  readonly modelId: string;
  readonly modelName: string;
  readonly providerName: string;
  readonly baseUrl?: string | null;
  readonly apiKey?: string | null;
  readonly authHeaderEntries?: ReadonlyArray<readonly [string, string]>;
}

export interface ResolvedGlobalDecisionsClient {
  readonly client: DotAgentsDecisionsClient;
  readonly modelId: string;
  readonly modelName: string;
  readonly providerName: string;
  readonly endpoint: string;
  readonly apiKey?: string | null;
}

export interface ResolvedGlobalLiveClient extends ResolvedGlobalTextClient {
  readonly baseUrl: string | null;
  readonly apiKey: string | null;
  readonly realtimeProtocol: HandoffLiveProtocol;
}

/**
 * Structural contract satisfied by `DotAgentsRuntimeContextFactory` (including
 * optional global resolvers introduced for Handoff) so Handoff domain/services
 * stay decoupled from the Models module implementation details.
 */
export abstract class HandoffModelResolverPort {
  abstract resolveGlobalTextClient(
    slot: CapabilityModelSlot,
    requiredCapability: ModelCapability,
    options?: { signal?: AbortSignal; mediaRoot?: string | null },
  ): Promise<ResolvedGlobalTextClient | null>;
  resolveGlobalEmbeddingsClient?(signal?: AbortSignal): Promise<DotAgentsEmbeddingsClient | null>;
  resolveGlobalDecisionsClient?(overrideRef?: string | null, signal?: AbortSignal): Promise<DotAgentsDecisionsClient | null>;
  resolveGlobalDecisionsDescriptor?(overrideRef?: string | null, signal?: AbortSignal): Promise<ResolvedGlobalDecisionsClient | null>;
  resolveGlobalAudioClient?(options?: { modelRef?: string | null; signal?: AbortSignal; mediaRoot?: string | null }): Promise<DotAgentsAudioClient | null>;
  resolveGlobalLiveClient?(options?: { modelRef?: string | null; signal?: AbortSignal; mediaRoot?: string | null }): Promise<ResolvedGlobalLiveClient | null>;
  resolveGlobalTextClientByRef?(
    modelRef: string | null | undefined,
    fallbackSlot: CapabilityModelSlot | null,
    requiredCapability: ModelCapability,
    options?: { signal?: AbortSignal; mediaRoot?: string | null },
  ): Promise<ResolvedGlobalTextClient | null>;
  resolveGlobalFallbackTextClients?(
    requiredCapability: 'text_generation' | 'image_input',
    options?: { excludeModelIds?: readonly string[]; signal?: AbortSignal; mediaRoot?: string | null; limit?: number },
  ): Promise<ResolvedGlobalTextClient[]>;
}

export interface HandoffCapabilityVector {
  readonly llm: boolean;
  readonly image: boolean;
  readonly decisions: boolean;
  readonly voiceStt: boolean;
  readonly voiceTts: boolean;
  readonly live: boolean;
  readonly liveProtocol?: HandoffLiveProtocol | null;
}

export interface HandoffActiveApp {
  readonly bundleId: string;
  readonly appName: string;
  readonly pid: number;
}

export interface HandoffOcrBlock {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface HandoffInkMark {
  readonly shape: string;
  readonly boxNorm: readonly [number, number, number, number];
  readonly label?: string | null;
}

export interface HandoffTurnHistoryEntry {
  readonly step: number;
  readonly userPrompt?: string;
  readonly actionSummary?: string;
  readonly resultSummary?: string;
  readonly sceneDiff?: number;
  readonly frameJpegBase64?: string | null;
  readonly timestampMs: number;
}

export interface HandoffPlaybookHint {
  readonly id: string;
  readonly bundleId: string;
  readonly appName: string;
  readonly intentTitle: string;
  readonly steps: readonly HandoffPlaybookStep[];
}

export interface HandoffResolvedClients {
  readonly llm?: DotAgentsModelClient | null;
  readonly image?: DotAgentsModelClient | null;
  readonly decisions?: DotAgentsDecisionsClient | null;
  readonly live?: ResolvedGlobalLiveClient | null;
  readonly audio?: DotAgentsAudioClient | null;
  readonly embeddings?: DotAgentsEmbeddingsClient | null;
}

export interface HandoffPrefetchedObservation {
  readonly runningApps: readonly DesktopAppInfo[];
  readonly elements: readonly DesktopAxElement[];
  readonly rawText: string;
  readonly app?: string;
}

export interface HandoffTurnInput {
  readonly sessionId: string;
  readonly turnIndex: number;
  readonly turnStep?: number;
  readonly userPrompt: string;
  readonly outputMode: HandoffOutputMode;
  readonly topology: HandoffTopologySummary;
  readonly capabilityVector: HandoffCapabilityVector;
  readonly clients: HandoffResolvedClients;
  readonly desktop: DesktopControlPort;
  readonly activeApp?: HandoffActiveApp | null;
  readonly prefetchedObservation?: HandoffPrefetchedObservation | null;
  readonly frameJpegBase64?: string | null;
  readonly frameWidth?: number;
  readonly frameHeight?: number;
  readonly ocrBlocks?: readonly HandoffOcrBlock[];
  readonly inkMarks?: readonly HandoffInkMark[];
  readonly playbooks?: readonly HandoffPlaybookHint[];
  readonly history: readonly HandoffTurnHistoryEntry[];
  readonly maxBatchActions: number;
  readonly signal?: AbortSignal;
}

export interface HandoffTurnPlan {
  readonly actions: HandoffAction[];
  readonly replyText: string;
  readonly done: boolean;
  readonly usedPieces: HandoffPieceId[];
  readonly needsUserInput?: boolean;
  readonly degradedFrom?: HandoffPieceId;
  readonly audioBase64?: string | null;
  readonly audioMimeType?: string | null;
  readonly screenContextSummary?: string;
  readonly axElements?: DesktopAxElement[];
}

export abstract class HandoffCognitionPort {
  abstract planTurn(input: HandoffTurnInput): Promise<HandoffTurnPlan>;
}
