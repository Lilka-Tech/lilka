import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import {
  AmbientCaptureConfigPatchSchema,
  AmbientCaptureConfigSchema,
  MeetingAudioScopeSchema,
  MeetingPolicySchema,
} from '@/shared/models/ambient-capture.schema';
import { AmbientSearchService } from '../../application/services/ambient-search.service';
import { AmbientSettingsService } from '../../application/services/ambient-settings.service';
import { AnnotatedCaptureService } from '../../application/services/annotated-capture.service';
import { DictationOrchestratorService } from '../../application/services/dictation-orchestrator.service';
import { MeetingOrchestratorService } from '../../application/services/meeting-orchestrator.service';
import { AmbientCaptureRepository } from '../../domain/repositories/ambient-capture.repository';

const PermissionsSchema = z.object({
  platform: z.string(),
  accessibility: z.boolean(),
  screenRecording: z.boolean(),
  microphone: z.string(),
  systemAudioSupported: z.boolean(),
});

const CleanupCapabilitiesSchema = z.object({
  appleIntelligence: z.object({
    available: z.boolean(),
    code: z.string(),
    reason: z.string(),
  }),
  catalogModelConfigured: z.boolean(),
  catalogModelId: z.string().nullable(),
  effectiveDefault: z.enum(['catalog_model', 'apple_intelligence', 'deterministic']),
});

const GlobalModelSlotsSchema = z.object({
  transcription: z.string().nullable(),
  audioInput: z.string().nullable(),
  audioGeneration: z.string().nullable(),
  transcriptCleanup: z.string().nullable(),
  imageInput: z.string().nullable(),
  videoInput: z.string().nullable(),
  embeddings: z.string().nullable(),
  decisions: z.string().nullable(),
  live: z.string().nullable(),
});

const DictationEntrySchema = z.object({
  id: z.string(),
  rawText: z.string(),
  processedText: z.string(),
  cleanupProfile: z.string().nullable().optional(),
  cleanupModel: z.string().nullable().optional(),
  cleanupLatencyMs: z.number().nullable().optional(),
  cleanupFallbackReason: z.string().nullable().optional(),
  appBundleId: z.string().nullable().optional(),
  appName: z.string().nullable().optional(),
  modelId: z.string().nullable().optional(),
  providerName: z.string().nullable().optional(),
  durationMs: z.number(),
  status: z.string(),
  createdAt: z.date(),
});

const CaptureEntrySchema = z.object({
  id: z.string(),
  title: z.string(),
  bundlePath: z.string(),
  appName: z.string().nullable().optional(),
  durationMs: z.number(),
  transcriptText: z.string(),
  summaryMarkdown: z.string(),
  imageAnalysis: z.string().nullable().optional(),
  videoAnalysis: z.string().nullable().optional(),
  keyframeCount: z.number(),
  markCount: z.number(),
  clipboardPrompt: z.string(),
  hasVideo: z.boolean(),
  hasAudio: z.boolean(),
  createdAt: z.date(),
});

const MeetingOfferSchema = z.object({
  offerId: z.string(),
  providerKey: z.string(),
  sourceLabel: z.string(),
  bundleId: z.string(),
  appName: z.string(),
  pid: z.number(),
  browserUrl: z.string().nullable().optional(),
  windowTitle: z.string().nullable().optional(),
  detectedAtMs: z.number(),
});

const MeetingStatusSchema = z.object({
  active: z.boolean(),
  sessionId: z.string().nullable(),
  projectId: z.string().nullable(),
  title: z.string().nullable(),
  scope: MeetingAudioScopeSchema.nullable(),
  paused: z.boolean(),
  micMuted: z.boolean(),
  micRms: z.number(),
  sourceRms: z.number(),
  elapsedMs: z.number(),
  sourceSilenceWarning: z.boolean(),
  micSilenceWarning: z.boolean(),
  activeOffer: MeetingOfferSchema.nullable(),
});

const UpdateConfigInput = AmbientCaptureConfigPatchSchema;

const OpenSettingsPaneInput = z.object({
  kind: z.enum(['accessibility', 'screen_recording', 'microphone', 'system_audio']),
});

const SetMeetingPolicyInput = z.object({
  providerKey: z.string().min(1).max(160),
  policy: MeetingPolicySchema.nullable(),
});

const ListLimitInput = z.object({ limit: z.number().int().min(1).max(200).optional() }).optional();
const IdInput = z.object({ id: UuidSchema });

const StartDictationInput = z.object({ raw: z.boolean().optional() }).optional();
const StopDictationInput = z.object({ autoPaste: z.boolean().optional() }).optional();

const StartMeetingInputSchema = z.object({
  projectId: UuidSchema.nullable().optional(),
  scope: MeetingAudioScopeSchema,
  title: z.string().trim().max(200).nullable().optional(),
  offerId: z.string().max(120).nullable().optional(),
  providerKey: z.string().max(160).nullable().optional(),
  automatic: z.boolean().optional(),
});

const AssignCaptureProjectInput = z.object({
  captureId: UuidSchema,
  projectId: UuidSchema.nullable(),
});

const AssignMeetingProjectInput = z.object({
  meetingId: UuidSchema,
  projectId: UuidSchema.nullable(),
});

const MeetingControlsInput = z.object({
  paused: z.boolean().optional(),
  micMuted: z.boolean().optional(),
});

const OfferActionInput = z.object({
  offerId: z.string().min(1).max(120),
  providerKey: z.string().min(1).max(160).optional(),
});

const ZoomCaptureInput = z.object({
  captureId: UuidSchema,
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  fps: z.number().min(0.2).max(4).optional(),
  maxFrames: z.number().int().min(1).max(24).optional(),
});

const SearchInput = z.object({
  query: z.string().trim().min(1).max(400),
  projectId: UuidSchema.nullable().optional(),
  scope: z.enum(['all', 'meetings', 'captures', 'handoff']).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

@Router()
export class AmbientCaptureRouter {
  constructor(
    private readonly settings: AmbientSettingsService,
    private readonly repository: AmbientCaptureRepository,
    private readonly dictation: DictationOrchestratorService,
    private readonly captures: AnnotatedCaptureService,
    private readonly meetings: MeetingOrchestratorService,
    private readonly search: AmbientSearchService,
  ) {}

  @Query({ output: AmbientCaptureConfigSchema })
  getConfig() {
    return this.settings.getConfig();
  }

  @Mutation({ input: UpdateConfigInput, output: AmbientCaptureConfigSchema })
  updateConfig(@Input() input: z.infer<typeof UpdateConfigInput>) {
    return this.settings.updateConfig(input);
  }

  @Query({ output: PermissionsSchema })
  getPermissions() {
    return this.settings.getPermissions();
  }

  @Mutation({ input: OpenSettingsPaneInput, output: z.object({ opened: z.boolean() }) })
  openSystemSettingsPane(@Input() input: z.infer<typeof OpenSettingsPaneInput>) {
    return { opened: this.settings.openSystemSettingsPane(input.kind) };
  }

  @Mutation({ output: z.object({ granted: z.boolean() }) })
  requestScreenCaptureAccess() {
    return { granted: this.settings.requestScreenCaptureAccess() };
  }

  @Query({ output: CleanupCapabilitiesSchema })
  getCleanupCapabilities() {
    return this.settings.getCleanupCapabilities();
  }

  @Query({ output: GlobalModelSlotsSchema })
  getGlobalModelSlots() {
    return this.settings.getGlobalModelSlots();
  }

  @Query({ output: z.array(z.object({ id: z.string(), name: z.string(), isDefault: z.boolean() })) })
  listAudioInputs() {
    return this.settings.listAudioInputs();
  }

  @Query({
    output: z.array(
      z.object({
        pid: z.number(),
        processObjectId: z.number(),
        bundleId: z.string(),
        appName: z.string(),
        isRunningInput: z.boolean(),
        isRunningOutput: z.boolean(),
      }),
    ),
  })
  listAudioProcesses() {
    return this.settings.listAudioProcesses();
  }

  @Query({ input: ListLimitInput, output: z.array(DictationEntrySchema) })
  listDictations(@Input() input?: { limit?: number }) {
    return this.repository.listDictations(input?.limit ?? 50);
  }

  @Mutation({ input: IdInput, output: z.object({ deleted: z.boolean() }) })
  async deleteDictation(@Input() input: { id: string }) {
    return { deleted: await this.repository.deleteDictation(input.id) };
  }

  @Mutation({ input: StartDictationInput, output: z.object({ started: z.boolean(), appName: z.string().nullable() }) })
  async startDictation(@Input() input?: { raw?: boolean }) {
    try {
      return await this.dictation.startNativeDictation(input);
    } catch (error) {
      throwAmbientError(error);
    }
  }

  @Mutation({
    input: StopDictationInput,
    output: z
      .object({
        entry: DictationEntrySchema,
        pasted: z.boolean(),
        pasteStrategy: z.string().nullable(),
      })
      .nullable(),
  })
  async stopDictation(@Input() input?: { autoPaste?: boolean }) {
    try {
      return await this.dictation.stopNativeDictation(input);
    } catch (error) {
      throwAmbientError(error);
    }
  }

  @Mutation({ output: z.object({ cancelled: z.boolean() }) })
  cancelDictation() {
    return this.dictation.cancelNativeDictation();
  }

  @Mutation({ output: z.object({ pasted: z.boolean(), text: z.string().nullable() }) })
  pasteLastDictation() {
    return this.dictation.pasteLastDictation();
  }

  @Query({ input: ListLimitInput, output: z.array(CaptureEntrySchema) })
  listCaptures(@Input() input?: { limit?: number }) {
    return this.repository.listCaptures(input?.limit ?? 50);
  }

  @Query({ input: IdInput, output: CaptureEntrySchema.nullable() })
  getCapture(@Input() input: { id: string }) {
    return this.repository.findCaptureById(input.id);
  }

  @Mutation({ input: IdInput, output: z.object({ copied: z.boolean(), prompt: z.string() }) })
  async copyCapturePrompt(@Input() input: { id: string }) {
    try {
      return await this.captures.copyPromptToClipboard(input.id);
    } catch (error) {
      throwAmbientError(error);
    }
  }

  @Mutation({ input: ZoomCaptureInput, output: z.object({ files: z.array(z.string()) }) })
  async zoomCaptureFrames(@Input() input: z.infer<typeof ZoomCaptureInput>) {
    try {
      return { files: await this.captures.zoomCaptureFrames(input.captureId, input.startSec, input.endSec, input.fps, input.maxFrames) };
    } catch (error) {
      throwAmbientError(error);
    }
  }

  @Mutation({ input: IdInput, output: z.object({ deleted: z.boolean() }) })
  async deleteCapture(@Input() input: { id: string }) {
    return { deleted: await this.captures.deleteCapture(input.id) };
  }

  @Mutation({
    input: AssignCaptureProjectInput,
    output: z.object({
      projectId: z.string().nullable(),
      bundlePath: z.string(),
      clipboardPrompt: z.string(),
      copiedToClipboard: z.boolean(),
    }),
  })
  async assignCaptureProject(@Input() input: z.infer<typeof AssignCaptureProjectInput>) {
    try {
      const res = await this.captures.assignCaptureProject(input.captureId, input.projectId);
      return {
        projectId: res.projectId,
        bundlePath: res.bundlePath,
        clipboardPrompt: res.clipboardPrompt,
        copiedToClipboard: res.copiedToClipboard,
      };
    } catch (error) {
      throwAmbientError(error);
    }
  }

  @Query({ output: MeetingStatusSchema })
  getMeetingStatus() {
    return this.meetings.getStatus();
  }

  @Mutation({ input: StartMeetingInputSchema, output: MeetingStatusSchema })
  async startMeeting(@Input() input: z.infer<typeof StartMeetingInputSchema>) {
    try {
      return await this.meetings.startMeeting(input);
    } catch (error) {
      throwAmbientError(error);
    }
  }

  @Mutation({ input: MeetingControlsInput, output: MeetingStatusSchema })
  setMeetingControls(@Input() input: z.infer<typeof MeetingControlsInput>) {
    return this.meetings.setControls(input);
  }

  @Mutation({
    output: z
      .object({
        recordingId: z.string(),
        projectId: z.string().nullable(),
        name: z.string(),
        bundleDir: z.string(),
        clipboardPrompt: z.string(),
        copiedToClipboard: z.boolean(),
      })
      .nullable(),
  })
  async stopMeeting() {
    try {
      const result = await this.meetings.stopMeeting();
      if (!result) return null;
      return {
        recordingId: result.recordingId,
        projectId: result.projectId,
        name: result.name,
        bundleDir: result.bundleDir,
        clipboardPrompt: result.clipboardPrompt,
        copiedToClipboard: result.copiedToClipboard,
      };
    } catch (error) {
      throwAmbientError(error);
    }
  }

  @Mutation({
    input: AssignMeetingProjectInput,
    output: z.object({
      meetingId: z.string(),
      projectId: z.string().nullable(),
      bundleDir: z.string(),
      clipboardPrompt: z.string(),
      copiedToClipboard: z.boolean(),
      recordingId: z.string().nullable(),
    }),
  })
  async assignMeetingProject(@Input() input: z.infer<typeof AssignMeetingProjectInput>) {
    try {
      return await this.meetings.assignMeetingProject(input.meetingId, input.projectId);
    } catch (error) {
      throwAmbientError(error);
    }
  }

  @Mutation({ output: z.object({ cancelled: z.boolean() }) })
  cancelMeeting() {
    return this.meetings.cancelMeeting();
  }

  @Mutation({ input: OfferActionInput, output: z.object({ dismissed: z.boolean() }) })
  dismissMeetingOffer(@Input() input: z.infer<typeof OfferActionInput>) {
    return this.meetings.dismissOffer(input.offerId);
  }

  @Mutation({ input: OfferActionInput, output: z.object({ updated: z.boolean() }) })
  neverOfferForProvider(@Input() input: z.infer<typeof OfferActionInput>) {
    return this.meetings.neverOfferForProvider(input.offerId, input.providerKey ?? 'unknown');
  }

  @Mutation({ input: SetMeetingPolicyInput, output: AmbientCaptureConfigSchema })
  setMeetingPolicy(@Input() input: z.infer<typeof SetMeetingPolicyInput>) {
    return this.settings.setMeetingPolicy(input.providerKey, input.policy);
  }

  @Mutation({ output: z.object({ ok: z.boolean() }) })
  keepRecordingAfterCallEnd() {
    return this.meetings.keepRecordingAfterCallEnd();
  }

  @Query({
    input: SearchInput,
    output: z.array(
      z.object({
        kind: z.enum(['meeting', 'capture', 'handoff']),
        id: z.string(),
        projectId: z.string().nullable(),
        title: z.string(),
        snippet: z.string(),
        score: z.number(),
        bundlePath: z.string(),
        createdAt: z.string(),
      }),
    ),
  })
  searchAmbient(@Input() input: z.infer<typeof SearchInput>) {
    return this.search.search(input);
  }
}

function throwAmbientError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}
