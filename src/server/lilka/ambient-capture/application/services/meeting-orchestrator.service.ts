import { randomUUID } from 'node:crypto';
import { access, chmod, cp, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import type { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { RecordingRepository } from '@/server/lilka/recordings/domain/repositories/recording.repository';
import { assertRecordingPath } from '@/server/lilka/recordings/domain/services/recording-storage';
import { type TranscriptionSegment, TranscriptionService, type WhisperModel } from '@/server/lilka/tools/application/services/transcription.service';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { MeetingAudioScope } from '@/shared/models/ambient-capture.schema';
import { resolveCanonicalBundleId, sanitizeExternalLabel } from '../../domain/meetings/meeting-catalog';
import { MeetingDetectorMachine, type MeetingOffer, type PassiveAudioObservation } from '../../domain/meetings/meeting-detector';
import { buildMeetingClipboardPrompt, resolveGlobalMeetingsRoot, resolveProjectAgentsRoot } from '../../domain/meetings/meeting-prompt.builder';
import {
  loadAmbientNativeAddon,
  type NativeDualTrackStatus,
  type NativeDualTrackSummary,
  type NativeEchoAssessment,
} from '../../outbound/ambient-native.loader';
import { AmbientEventsService } from './ambient-events.service';
import { AmbientSettingsService } from './ambient-settings.service';
import { TranscriptCleanupService } from './transcript-cleanup.service';

export interface StartMeetingInput {
  projectId?: string | null;
  scope: MeetingAudioScope;
  title?: string | null;
  offerId?: string | null;
  providerKey?: string | null;
  automatic?: boolean;
}

export interface MeetingSessionStatus {
  active: boolean;
  sessionId: string | null;
  projectId: string | null;
  title: string | null;
  scope: MeetingAudioScope | null;
  paused: boolean;
  micMuted: boolean;
  micRms: number;
  sourceRms: number;
  elapsedMs: number;
  sourceSilenceWarning: boolean;
  micSilenceWarning: boolean;
  activeOffer: MeetingOffer | null;
}

export interface StopMeetingResult {
  recordingId: string;
  projectId: string | null;
  name: string;
  bundleDir: string;
  clipboardPrompt: string;
  copiedToClipboard: boolean;
  recording: RecordingEntity | null;
  transcriptMarkdown: string;
  notesMarkdown: string;
}

export interface AssignMeetingProjectResult {
  meetingId: string;
  projectId: string | null;
  bundleDir: string;
  clipboardPrompt: string;
  copiedToClipboard: boolean;
  recordingId: string | null;
}

interface ActiveMeetingSession {
  sessionId: string;
  recordingId: string;
  projectId: string | null;
  title: string;
  scope: MeetingAudioScope;
  bundleDir: string;
  micWavPath: string;
  sourceWavPath: string;
  startedAtMs: number;
  automatic: boolean;
}

interface FinishedMeetingRecord {
  meetingId: string;
  projectId: string | null;
  title: string;
  scope: MeetingAudioScope;
  bundleDir: string;
  durationMs: number;
  summaryExcerpt: string;
  transcriptMarkdown: string;
  notesMarkdown: string;
  clipboardPrompt: string;
  hasSourceAudio: boolean;
}

interface AttributedTurn {
  speaker: 'Você' | 'Outros';
  startSec: number;
  endSec: number;
  text: string;
}

function pathExists(target: string): Promise<boolean> {
  return access(target).then(
    () => true,
    () => false,
  );
}

async function moveDirectorySafe(src: string, dest: string): Promise<void> {
  if (resolve(src) === resolve(dest)) return;
  await mkdir(resolve(dest, '..'), { recursive: true, mode: 0o700 });
  try {
    await rename(src, dest);
  } catch {
    await cp(src, dest, { recursive: true });
    await rm(src, { recursive: true, force: true }).catch(() => undefined);
  }
}

function formatClockSec(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function copyTextNatively(text: string): boolean {
  const addon = loadAmbientNativeAddon();
  if (!addon) return false;
  try {
    addon.copyTextToClipboard(text);
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class MeetingOrchestratorService {
  private readonly detector = new MeetingDetectorMachine();
  private readonly finishedMeetings = new Map<string, FinishedMeetingRecord>();
  private activeSession: ActiveMeetingSession | null = null;

  constructor(
    private readonly projectRepository: ProjectRepository,
    private readonly recordingRepository: RecordingRepository,
    private readonly settings: AmbientSettingsService,
    private readonly transcription: TranscriptionService,
    private readonly cleanup: TranscriptCleanupService,
    private readonly contextFactory: DotAgentsRuntimeContextFactory,
    private readonly events: AmbientEventsService,
    @Optional() private readonly fireEventTrigger?: FireEventTriggerUseCase,
  ) {}

  async observePassiveActivity(observations: readonly PassiveAudioObservation[]): Promise<{ transition: string }> {
    const config = await this.settings.getConfig();
    if (!config.meetingDetectionEnabled && !this.activeSession) return { transition: 'disabled' };
    const transition = this.detector.observe(observations, config.meetingAppPolicies, Date.now(), config.meetingDetectionMode);
    if (transition.type === 'offer') return this.handleDetectedOffer(transition.offer, transition.policy, config);
    this.emitNonOfferTransition(transition);
    return { transition: transition.type };
  }

  private async handleDetectedOffer(
    offer: MeetingOffer,
    policy: 'auto' | 'ask',
    config: Awaited<ReturnType<AmbientSettingsService['getConfig']>>,
  ): Promise<{ transition: string }> {
    if (policy === 'auto') {
      await this.autoStartDetectedMeeting(offer);
      return { transition: 'auto_started' };
    }
    this.events.emit({ type: 'meeting.offer', offer });
    this.events.emit({
      type: 'ambient.state',
      state: 'meeting_offer',
      detail: {
        ...offer,
        defaultProjectId: config.defaultMeetingProjectId ?? config.lastMeetingProjectId ?? null,
      },
    });
    return { transition: 'offer' };
  }

  private emitNonOfferTransition(
    transition:
      | { type: 'none' }
      | { type: 'withdraw_offer'; offerId: string }
      | { type: 'call_ended_during_recording'; providerKey: string; sourceLabel: string },
  ): void {
    if (transition.type === 'withdraw_offer') {
      this.events.emit({ type: 'meeting.offer_withdrawn', offerId: transition.offerId });
      if (!this.activeSession) this.events.emit({ type: 'ambient.state', state: 'idle' });
    } else if (transition.type === 'call_ended_during_recording') {
      this.events.emit({ type: 'meeting.call_ended', providerKey: transition.providerKey, sourceLabel: transition.sourceLabel });
    }
  }

  private async autoStartDetectedMeeting(offer: MeetingOffer): Promise<void> {
    if (this.activeSession) return;
    try {
      const windowTitle = offer.windowTitle?.trim();
      const title = windowTitle && windowTitle.toLowerCase() !== offer.sourceLabel.toLowerCase() ? `${offer.sourceLabel} · ${windowTitle}` : null;
      await this.startMeeting({
        projectId: undefined,
        title,
        offerId: offer.offerId,
        providerKey: offer.providerKey,
        automatic: true,
        scope: {
          mode: 'app',
          label: offer.sourceLabel,
          bundleId: offer.bundleId || undefined,
          pid: offer.pid > 0 ? offer.pid : undefined,
          windowTitle: offer.windowTitle || undefined,
        },
      });
    } catch {
      this.detector.dismissOffer(offer.offerId, Date.now());
    }
  }

  getStatus(): MeetingSessionStatus {
    const activeOffer = this.detector.getActiveOffer();
    if (!this.activeSession) {
      return {
        active: false,
        sessionId: null,
        projectId: null,
        title: null,
        scope: null,
        paused: false,
        micMuted: false,
        micRms: 0,
        sourceRms: 0,
        elapsedMs: 0,
        sourceSilenceWarning: false,
        micSilenceWarning: false,
        activeOffer,
      };
    }
    const nativeStatus = this.readNativeDualTrackStatus(this.activeSession.startedAtMs);
    return {
      active: true,
      sessionId: this.activeSession.sessionId,
      projectId: this.activeSession.projectId,
      title: this.activeSession.title,
      scope: this.activeSession.scope,
      paused: nativeStatus.paused,
      micMuted: nativeStatus.micMuted,
      micRms: nativeStatus.micRms,
      sourceRms: nativeStatus.sourceRms,
      elapsedMs: nativeStatus.elapsedMs || Date.now() - this.activeSession.startedAtMs,
      sourceSilenceWarning: nativeStatus.sourceSilenceWarning,
      micSilenceWarning: nativeStatus.micSilenceWarning,
      activeOffer: null,
    };
  }

  dismissOffer(offerId: string): { dismissed: boolean } {
    const dismissed = this.detector.dismissOffer(offerId, Date.now());
    if (dismissed) {
      this.events.emit({ type: 'meeting.offer_withdrawn', offerId });
      if (!this.activeSession) this.events.emit({ type: 'ambient.state', state: 'idle' });
    }
    return { dismissed };
  }

  async neverOfferForProvider(offerId: string, providerKey: string): Promise<{ updated: true }> {
    await this.settings.setMeetingPolicy(providerKey, 'never');
    this.detector.dismissOffer(offerId, Date.now());
    this.events.emit({ type: 'meeting.offer_withdrawn', offerId });
    if (!this.activeSession) this.events.emit({ type: 'ambient.state', state: 'idle' });
    return { updated: true };
  }

  keepRecordingAfterCallEnd(): { ok: true } {
    this.detector.keepRecordingAfterCallEnd(Date.now());
    return { ok: true };
  }

  private resolveMeetingTitle(requested: string | null | undefined, scopeLabel: string): string {
    const trimmed = requested?.trim();
    return trimmed || `${scopeLabel} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  }

  private buildDualTrackPayload(
    scope: MeetingAudioScope,
    micWavPath: string,
    sourceWavPath: string,
    micDeviceName: string | null | undefined,
    targetPids: number[],
  ): string {
    const resolvedScope = scope.mode === 'system' ? 'system' : scope.bundleId ? 'app' : 'pid';
    const resolvedPid = targetPids[0] ?? (scope.pid && scope.pid > 0 ? scope.pid : null);
    return JSON.stringify({
      scope: resolvedScope,
      bundleId: scope.bundleId ?? null,
      pid: resolvedPid,
      micDeviceName: micDeviceName ?? null,
      micOutputPath: micWavPath,
      sourceOutputPath: sourceWavPath,
    });
  }

  async startMeeting(input: StartMeetingInput): Promise<MeetingSessionStatus> {
    const config = await this.settings.getConfig();
    const project = await this.resolveOptionalStartProject(input.projectId, config.defaultMeetingProjectId);
    const addon = loadAmbientNativeAddon();
    if (!addon) throw new BadRequestException('Captura nativa de áudio de reunião está disponível apenas no macOS.');

    const recordingId = randomUUID();
    const bundleDir = await this.allocateMeetingBundleDir(recordingId, project);
    const micWavPath = join(bundleDir, 'mic.wav');
    const sourceWavPath = join(bundleDir, 'source.wav');
    const safeScopeLabel = sanitizeExternalLabel(input.scope.label, 'Reunião', 100);
    const title = this.resolveMeetingTitle(input.title, safeScopeLabel);

    addon.startDualTrackCapture(
      this.buildDualTrackPayload(input.scope, micWavPath, sourceWavPath, config.preferredMicDevice, this.resolveTargetPidsForScope(input.scope)),
    );

    const nowMs = Date.now();
    this.registerDetectorStart(input, safeScopeLabel, nowMs);
    if (project) await this.settings.rememberLastMeetingProject(project.id);

    this.activeSession = {
      sessionId: recordingId,
      recordingId,
      projectId: project?.id ?? null,
      title,
      scope: input.scope,
      bundleDir,
      micWavPath,
      sourceWavPath,
      startedAtMs: nowMs,
      automatic: Boolean(input.automatic),
    };
    this.emitMeetingStarted(this.activeSession, project?.name ?? null, safeScopeLabel);
    return this.getStatus();
  }

  private emitMeetingStarted(session: ActiveMeetingSession, projectName: string | null, scopeLabel: string): void {
    this.events.emit({
      type: 'meeting.started',
      sessionId: session.sessionId,
      projectId: session.projectId,
      scopeLabel,
      automatic: session.automatic,
    });
    this.events.emit({
      type: 'ambient.state',
      state: 'meeting_recording',
      detail: {
        sessionId: session.sessionId,
        projectId: session.projectId,
        projectName,
        title: session.title,
        scopeLabel,
        automatic: session.automatic,
      },
    });
  }

  setControls(controls: { paused?: boolean; micMuted?: boolean }): MeetingSessionStatus {
    const addon = loadAmbientNativeAddon();
    if (addon && this.activeSession) addon.setDualTrackControls(controls.paused ?? null, controls.micMuted ?? null);
    return this.getStatus();
  }

  async cancelMeeting(): Promise<{ cancelled: true }> {
    const session = this.activeSession;
    this.activeSession = null;
    this.detector.recordingStopped(Date.now());
    const addon = loadAmbientNativeAddon();
    if (addon && session) {
      try {
        addon.stopDualTrackCaptureJson();
      } catch {
        // Ignore stop errors on cancel.
      }
      await rm(session.bundleDir, { recursive: true, force: true }).catch(() => undefined);
    }
    this.events.emit({ type: 'ambient.state', state: 'idle' });
    return { cancelled: true };
  }

  async stopMeeting(): Promise<StopMeetingResult | null> {
    const session = this.activeSession;
    if (!session) return null;
    this.activeSession = null;
    this.detector.recordingStopped(Date.now());

    const addon = loadAmbientNativeAddon();
    if (!addon) {
      this.events.emit({ type: 'ambient.state', state: 'idle' });
      return null;
    }

    this.events.emit({ type: 'ambient.state', state: 'processing', detail: { kind: 'meeting', title: session.title } });
    const summary = JSON.parse(addon.stopDualTrackCaptureJson()) as NativeDualTrackSummary;
    return this.finalizeMeetingSession(session, summary, addon);
  }

  async finalizeMeetingFromFiles(input: {
    projectId?: string | null;
    scope: MeetingAudioScope;
    title?: string | null;
    micWavPath: string;
    sourceWavPath: string;
    durationMs?: number;
  }): Promise<StopMeetingResult> {
    const config = await this.settings.getConfig();
    const project = await this.resolveOptionalStartProject(input.projectId, config.defaultMeetingProjectId);
    const recordingId = randomUUID();
    const bundleDir = await this.allocateMeetingBundleDir(recordingId, project);
    const micWavPath = join(bundleDir, 'mic.wav');
    const sourceWavPath = join(bundleDir, 'source.wav');
    await Promise.all([cp(input.micWavPath, micWavPath), cp(input.sourceWavPath, sourceWavPath)]);
    const safeScopeLabel = sanitizeExternalLabel(input.scope.label, 'Reunião', 100);
    const title = this.resolveMeetingTitle(input.title, safeScopeLabel);
    const session: ActiveMeetingSession = {
      sessionId: recordingId,
      recordingId,
      projectId: project?.id ?? null,
      title,
      scope: input.scope,
      bundleDir,
      micWavPath,
      sourceWavPath,
      startedAtMs: Date.now() - (input.durationMs ?? 1_000),
      automatic: false,
    };
    const [micStat, sourceStat] = await Promise.all([stat(micWavPath).catch(() => ({ size: 0 })), stat(sourceWavPath).catch(() => ({ size: 0 }))]);
    const summary: NativeDualTrackSummary = {
      micOutputPath: micWavPath,
      sourceOutputPath: sourceWavPath,
      durationMs: Math.max(1_000, input.durationMs ?? 1_000),
      micSamples: Math.max(0, Math.floor((micStat.size - 44) / 2)),
      sourceSamples: Math.max(0, Math.floor((sourceStat.size - 44) / 2)),
      sourceDroppedSamples: 0,
      micDigitalSilence: micStat.size <= 44,
      sourceDigitalSilence: sourceStat.size <= 44,
    };
    if (project) await this.settings.rememberLastMeetingProject(project.id);
    return this.finalizeMeetingSession(session, summary, loadAmbientNativeAddon());
  }

  private async finalizeMeetingSession(
    session: ActiveMeetingSession,
    summary: NativeDualTrackSummary,
    addon: ReturnType<typeof loadAmbientNativeAddon>,
  ): Promise<StopMeetingResult> {
    const durationMs = Math.max(1_000, summary.durationMs || Date.now() - session.startedAtMs);
    const [config, language] = await Promise.all([this.settings.getConfig(), this.settings.getTranscriptionLanguage()]);
    const [micSegments, sourceSegments] = await Promise.all([
      summary.micDigitalSilence ? Promise.resolve([]) : this.transcribeTrack(session.micWavPath, language),
      summary.sourceDigitalSilence ? Promise.resolve([]) : this.transcribeTrack(session.sourceWavPath, language),
    ]);

    const filteredMic = await this.filterSpeakerBleed(addon, session.micWavPath, session.sourceWavPath, micSegments);
    const turns = await this.mergeAndCleanTurns(filteredMic, sourceSegments, config, language);
    const transcriptMarkdown = this.renderTranscriptMarkdown(session, durationMs, turns);
    const notesMarkdown = await this.generateMeetingNotes(session, transcriptMarkdown);
    const clipboardPrompt = buildMeetingClipboardPrompt({ id: session.recordingId, title: session.title, bundleDir: session.bundleDir });

    await this.writeMeetingBundleFiles(session, summary, durationMs, turns.length, transcriptMarkdown, notesMarkdown, clipboardPrompt);

    const summaryExcerpt = notesMarkdown
      .replace(/^#.*\n+/, '')
      .trim()
      .slice(0, 600);
    const hasSourceAudio = !summary.sourceDigitalSilence && (await pathExists(session.sourceWavPath));
    const finishedRecord: FinishedMeetingRecord = {
      meetingId: session.recordingId,
      projectId: session.projectId,
      title: session.title,
      scope: session.scope,
      bundleDir: session.bundleDir,
      durationMs,
      summaryExcerpt,
      transcriptMarkdown,
      notesMarkdown,
      clipboardPrompt,
      hasSourceAudio,
    };
    this.finishedMeetings.set(session.recordingId, finishedRecord);

    const { recording, projectName } = await this.finalizeMeetingProjectAttachment(finishedRecord, session.projectId);
    const copiedToClipboard = copyTextNatively(clipboardPrompt);
    this.emitMeetingFinished(finishedRecord, copiedToClipboard, projectName);

    return {
      recordingId: session.recordingId,
      projectId: session.projectId,
      name: session.title,
      bundleDir: session.bundleDir,
      clipboardPrompt,
      copiedToClipboard,
      recording,
      transcriptMarkdown,
      notesMarkdown,
    };
  }

  private async finalizeMeetingProjectAttachment(
    record: FinishedMeetingRecord,
    projectId: string | null,
  ): Promise<{ recording: RecordingEntity | null; projectName: string | null }> {
    if (!projectId) return { recording: null, projectName: null };
    const [recording, project] = await Promise.all([this.attachRecordingToProject(record, projectId), this.projectRepository.findById(projectId)]);
    return { recording, projectName: project?.name ?? null };
  }

  private async confirmExistingMeetingProject(record: FinishedMeetingRecord, projectId: string): Promise<AssignMeetingProjectResult> {
    const existingProject = await this.projectRepository.findById(projectId);
    const copiedToClipboard = copyTextNatively(record.clipboardPrompt);
    this.events.emit({
      type: 'ambient.state',
      state: 'result_toast',
      detail: { id: record.meetingId, title: record.title, copiedToClipboard, projectName: existingProject?.name ?? null },
    });
    return {
      meetingId: record.meetingId,
      projectId: record.projectId,
      bundleDir: record.bundleDir,
      clipboardPrompt: record.clipboardPrompt,
      copiedToClipboard,
      recordingId: record.meetingId,
    };
  }

  async assignMeetingProject(meetingId: string, projectId: string | null): Promise<AssignMeetingProjectResult> {
    const record = await this.loadFinishedMeetingRecord(meetingId);
    if (!record) throw new NotFoundException('Reunião não encontrada.');

    if (!projectId?.trim()) {
      const copied = copyTextNatively(record.clipboardPrompt);
      this.events.emit({ type: 'ambient.state', state: 'idle' });
      return {
        meetingId: record.meetingId,
        projectId: null,
        bundleDir: record.bundleDir,
        clipboardPrompt: record.clipboardPrompt,
        copiedToClipboard: copied,
        recordingId: null,
      };
    }

    if (record.projectId === projectId) return this.confirmExistingMeetingProject(record, projectId);

    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundException('Projeto selecionado para a reunião não foi encontrado.');
    const agentsRoot = resolveProjectAgentsRoot(project);
    const targetDir = agentsRoot
      ? join(agentsRoot, 'meetings', basename(record.bundleDir))
      : join(await assertRecordingPath(project.id), basename(record.bundleDir));

    await moveDirectorySafe(record.bundleDir, targetDir);
    record.bundleDir = targetDir;
    record.projectId = project.id;
    record.clipboardPrompt = buildMeetingClipboardPrompt({ id: record.meetingId, title: record.title, bundleDir: targetDir });
    await this.updateMovedMeetingFiles(record);
    const recording = await this.attachRecordingToProject(record, project.id);
    await this.settings.rememberLastMeetingProject(project.id);

    const copiedToClipboard = copyTextNatively(record.clipboardPrompt);
    this.events.emit({
      type: 'ambient.state',
      state: 'result_toast',
      detail: { id: record.meetingId, title: record.title, copiedToClipboard, projectName: project.name },
    });
    return {
      meetingId: record.meetingId,
      projectId: project.id,
      bundleDir: targetDir,
      clipboardPrompt: record.clipboardPrompt,
      copiedToClipboard,
      recordingId: recording.id,
    };
  }

  private async resolveOptionalStartProject(projectId: string | null | undefined, defaultProjectId?: string | null) {
    if (this.activeSession) throw new BadRequestException('Já existe uma gravação de reunião em andamento.');
    if (projectId === null) return null;
    if (typeof projectId === 'string') {
      if (!projectId.trim()) return null;
      const project = await this.projectRepository.findById(projectId);
      if (!project) throw new NotFoundException('Projeto selecionado para a reunião não foi encontrado.');
      return project;
    }
    if (defaultProjectId?.trim()) {
      return (await this.projectRepository.findById(defaultProjectId)) ?? null;
    }
    return null;
  }

  private async allocateMeetingBundleDir(
    recordingId: string,
    project: { id: string; localFolderPath?: string | null; harnessRepositoryPath?: string | null } | null,
  ) {
    const slug = `${recordingId}.lilka-meeting`;
    const agentsRoot = project ? resolveProjectAgentsRoot(project) : null;
    const parent = agentsRoot ? join(agentsRoot, 'meetings') : project ? await assertRecordingPath(project.id) : resolveGlobalMeetingsRoot();
    const bundleDir = join(parent, slug);
    await mkdir(bundleDir, { recursive: true, mode: 0o700 });
    return bundleDir;
  }

  private async loadFinishedMeetingRecord(meetingId: string): Promise<FinishedMeetingRecord | null> {
    const cached = this.finishedMeetings.get(meetingId);
    if (cached) return cached;
    const candidateDir = join(resolveGlobalMeetingsRoot(), `${meetingId}.lilka-meeting`);
    const manifestRaw = await readFile(join(candidateDir, 'meeting.json'), 'utf8').catch(() => null);
    if (!manifestRaw) return null;
    const manifest = JSON.parse(manifestRaw) as {
      recordingId: string;
      projectId?: string | null;
      title: string;
      scope: MeetingAudioScope;
      durationMs: number;
      sourceDigitalSilence?: boolean;
    };
    const transcriptMarkdown = await readFile(join(candidateDir, 'transcript.md'), 'utf8').catch(() => '');
    const notesMarkdown = await readFile(join(candidateDir, 'notes.md'), 'utf8').catch(() => '');
    const clipboardPrompt = buildMeetingClipboardPrompt({ id: manifest.recordingId, title: manifest.title, bundleDir: candidateDir });
    const record: FinishedMeetingRecord = {
      meetingId: manifest.recordingId,
      projectId: manifest.projectId ?? null,
      title: manifest.title,
      scope: manifest.scope,
      bundleDir: candidateDir,
      durationMs: manifest.durationMs || 1000,
      summaryExcerpt: notesMarkdown
        .replace(/^#.*\n+/, '')
        .trim()
        .slice(0, 600),
      transcriptMarkdown,
      notesMarkdown,
      clipboardPrompt,
      hasSourceAudio: !manifest.sourceDigitalSilence && (await pathExists(join(candidateDir, 'source.wav'))),
    };
    this.finishedMeetings.set(meetingId, record);
    return record;
  }

  private async updateMovedMeetingFiles(record: FinishedMeetingRecord): Promise<void> {
    await writeFile(join(record.bundleDir, 'prompt.txt'), `${record.clipboardPrompt}\n`, { mode: 0o600 }).catch(() => undefined);
    const manifestPath = join(record.bundleDir, 'meeting.json');
    const raw = await readFile(manifestPath, 'utf8').catch(() => null);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      parsed.projectId = record.projectId;
      parsed.bundleDir = record.bundleDir;
      await writeFile(manifestPath, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 });
    } catch {
      // Preserve existing manifest if unreadable.
    }
  }

  private async attachRecordingToProject(record: FinishedMeetingRecord, projectId: string): Promise<RecordingEntity> {
    const primaryAudioFilename = `${record.meetingId}.wav`;
    const projectRecordingsDir = await assertRecordingPath(projectId);
    await mkdir(projectRecordingsDir, { recursive: true, mode: 0o700 });
    const primaryAudioTarget = join(projectRecordingsDir, primaryAudioFilename);
    const chosenSource = record.hasSourceAudio ? join(record.bundleDir, 'source.wav') : join(record.bundleDir, 'mic.wav');

    if (await pathExists(chosenSource)) {
      await writeFile(primaryAudioTarget, Buffer.from(await Bun.file(chosenSource).arrayBuffer()), { mode: 0o600 });
    } else {
      await writeFile(primaryAudioTarget, Buffer.alloc(0), { mode: 0o600 });
    }
    await writeFile(join(projectRecordingsDir, `${record.meetingId}.transcript.md`), record.transcriptMarkdown, { mode: 0o600 });
    const audioStat = await stat(primaryAudioTarget).catch(() => ({ size: 0 }));

    const recording = await this.recordingRepository.create({
      id: record.meetingId,
      projectId,
      name: record.title,
      filename: primaryAudioFilename,
      durationMs: record.durationMs,
      fileSize: audioStat.size,
      kind: 'meeting',
      bundleDir: record.bundleDir,
      audioScope: `${record.scope.mode}:${record.scope.label}`,
      summary: record.summaryExcerpt || null,
      sources: [
        { type: 'audio', label: 'Microfone (Você)' },
        { type: 'audio', label: `${record.scope.label} (Outros)` },
      ],
    });
    this.fireMeetingTrigger(recording, primaryAudioTarget, record.bundleDir);
    return recording;
  }

  private emitMeetingFinished(record: FinishedMeetingRecord, copiedToClipboard: boolean, projectName: string | null = null): void {
    this.events.emit({
      type: 'meeting.finished',
      recordingId: record.meetingId,
      projectId: record.projectId,
      name: record.title,
      bundleDir: record.bundleDir,
      clipboardPrompt: record.clipboardPrompt,
    });
    this.events.emit({
      type: 'ambient.state',
      state: 'save_destination',
      detail: {
        kind: 'meeting',
        id: record.meetingId,
        title: record.title,
        bundlePath: record.bundleDir,
        clipboardPrompt: record.clipboardPrompt,
        copiedToClipboard,
        projectId: record.projectId,
        projectName,
      },
    });
  }

  private registerDetectorStart(input: StartMeetingInput, safeScopeLabel: string, nowMs: number): void {
    if (input.offerId) {
      this.detector.acceptOffer(input.offerId, nowMs);
      return;
    }
    const withdrawn = this.detector.markManualRecordingStarted(input.providerKey ?? input.scope.bundleId ?? 'manual', safeScopeLabel, nowMs);
    if (withdrawn) this.events.emit({ type: 'meeting.offer_withdrawn', offerId: withdrawn });
  }

  private readNativeDualTrackStatus(startedAtMs: number): NativeDualTrackStatus {
    const fallback: NativeDualTrackStatus = {
      active: true,
      paused: false,
      micMuted: false,
      micRms: 0,
      sourceRms: 0,
      elapsedMs: Date.now() - startedAtMs,
      sourceSilenceWarning: false,
      micSilenceWarning: false,
    };
    const addon = loadAmbientNativeAddon();
    if (!addon) return fallback;
    try {
      return JSON.parse(addon.dualTrackStatusJson()) as NativeDualTrackStatus;
    } catch {
      return fallback;
    }
  }

  private async writeMeetingBundleFiles(
    session: ActiveMeetingSession,
    summary: NativeDualTrackSummary,
    durationMs: number,
    turnsCount: number,
    transcriptMarkdown: string,
    notesMarkdown: string,
    clipboardPrompt: string,
  ): Promise<void> {
    await writeFile(join(session.bundleDir, 'transcript.md'), transcriptMarkdown, { mode: 0o600 });
    await writeFile(join(session.bundleDir, 'notes.md'), notesMarkdown, { mode: 0o600 });
    await writeFile(join(session.bundleDir, 'prompt.txt'), `${clipboardPrompt}\n`, { mode: 0o600 });

    const manifestTmp = join(session.bundleDir, 'meeting.json.tmp');
    await writeFile(
      manifestTmp,
      `${JSON.stringify(
        {
          version: 1,
          recordingId: session.recordingId,
          projectId: session.projectId,
          bundleDir: session.bundleDir,
          title: session.title,
          scope: session.scope,
          durationMs,
          createdAt: new Date().toISOString(),
          turnsCount,
          micDigitalSilence: summary.micDigitalSilence,
          sourceDigitalSilence: summary.sourceDigitalSilence,
        },
        null,
        2,
      )}\n`,
      { mode: 0o600 },
    );
    await chmod(manifestTmp, 0o600).catch(() => undefined);
    await rename(manifestTmp, join(session.bundleDir, 'meeting.json'));
  }

  private resolveTargetPidsForScope(scope: MeetingAudioScope): number[] {
    if (scope.mode === 'system') return [];
    const matched = new Set<number>();
    if (scope.pid && scope.pid > 0) matched.add(scope.pid);
    if (scope.bundleId) {
      const targetCanonical = resolveCanonicalBundleId(scope.bundleId, scope.label).toLowerCase();
      for (const proc of this.settings.listAudioProcesses()) {
        const procCanonical = resolveCanonicalBundleId(proc.bundleId, proc.appName).toLowerCase();
        if (procCanonical === targetCanonical && proc.pid > 0) matched.add(proc.pid);
      }
    }
    return [...matched];
  }

  private async transcribeTrack(wavPath: string, language: string | null): Promise<TranscriptionSegment[]> {
    if (!(await pathExists(wavPath))) return [];
    try {
      const result = await this.transcription.transcribeAudio({ path: wavPath, ...(language ? { language } : {}), wordTimestamps: true });
      if (result.segments.length > 0) return result.segments;
      return result.transcript.trim() ? [{ start: 0, end: result.durationSeconds ?? 1, text: result.transcript.trim() }] : [];
    } catch {
      return this.transcribeTrackWithInstalledWhisper(wavPath, language);
    }
  }

  private async transcribeTrackWithInstalledWhisper(wavPath: string, language: string | null): Promise<TranscriptionSegment[]> {
    const fallback = await this.findInstalledWhisperFallback();
    if (!fallback) return [];
    try {
      const local = await this.transcription.transcribeAudio({ path: wavPath, model: fallback, ...(language ? { language } : {}) });
      if (local.segments.length > 0) return local.segments;
      return local.transcript.trim() ? [{ start: 0, end: local.durationSeconds ?? 1, text: local.transcript.trim() }] : [];
    } catch {
      return [];
    }
  }

  private async findInstalledWhisperFallback(): Promise<WhisperModel | null> {
    const store = this.transcription.models;
    if (!store || typeof store.availablePath !== 'function') return null;
    for (const candidate of ['small', 'medium', 'large-v3', 'tiny'] as const) {
      const found = await store.availablePath(candidate).catch(() => null);
      if (found) return candidate;
    }
    return null;
  }

  private async filterSpeakerBleed(
    addon: ReturnType<typeof loadAmbientNativeAddon>,
    micWavPath: string,
    sourceWavPath: string,
    micSegments: readonly TranscriptionSegment[],
  ): Promise<TranscriptionSegment[]> {
    if (!addon || micSegments.length === 0 || !(await pathExists(micWavPath)) || !(await pathExists(sourceWavPath))) return [...micSegments];
    try {
      const payload: Array<[number, number]> = micSegments.map((seg) => {
        const startMs = Math.max(0, Math.round(seg.start * 1000));
        const endMs = Math.max(startMs + 100, Math.round(seg.end * 1000));
        return [startMs, endMs];
      });
      const assessments = JSON.parse(addon.assessWavEchoJson(micWavPath, sourceWavPath, JSON.stringify(payload))) as NativeEchoAssessment[];
      return micSegments.filter((_, idx) => assessments[idx]?.signal !== 'bleed');
    } catch {
      return [...micSegments];
    }
  }

  private async mergeAndCleanTurns(
    micSegments: readonly TranscriptionSegment[],
    sourceSegments: readonly TranscriptionSegment[],
    config: Awaited<ReturnType<AmbientSettingsService['getConfig']>>,
    language: string | null,
  ): Promise<AttributedTurn[]> {
    const rawTurns: AttributedTurn[] = [
      ...micSegments.map((seg) => ({ speaker: 'Você' as const, startSec: seg.start, endSec: seg.end, text: seg.text.trim() })),
      ...sourceSegments.map((seg) => ({ speaker: 'Outros' as const, startSec: seg.start, endSec: seg.end, text: seg.text.trim() })),
    ]
      .filter((t) => t.text.length > 0)
      .sort((a, b) => a.startSec - b.startSec);

    const merged: AttributedTurn[] = [];
    for (const turn of rawTurns) {
      const prev = merged.at(-1);
      if (prev && prev.speaker === turn.speaker && turn.startSec - prev.endSec <= 3) {
        prev.text = `${prev.text} ${turn.text}`.trim();
        prev.endSec = Math.max(prev.endSec, turn.endSec);
      } else {
        merged.push({ ...turn });
      }
    }

    const cleanedTurns: AttributedTurn[] = [];
    for (const turn of merged) {
      const cleaned = await this.cleanup.clean({ text: turn.text, config, language, budget: 'batch' });
      cleanedTurns.push({ ...turn, text: cleaned.text || turn.text });
    }
    return cleanedTurns;
  }

  private renderTranscriptMarkdown(session: ActiveMeetingSession, durationMs: number, turns: readonly AttributedTurn[]): string {
    const lines = [
      `# ${session.title}`,
      '',
      ...(session.projectId ? [`- **Projeto:** \`${session.projectId}\``] : ['- **Escopo:** Global (`~/.agents`)']),
      `- **Escopo de áudio:** ${session.scope.mode} (${session.scope.label})`,
      `- **Duração:** ${formatClockSec(durationMs / 1000)}`,
      `- **Data:** ${new Date().toISOString()}`,
      '',
      '## Transcrição',
      '',
    ];
    if (turns.length === 0) lines.push('_Nenhuma fala foi transcrita nesta reunião._');
    else {
      for (const turn of turns) lines.push(`**${turn.speaker}** · ${formatClockSec(turn.startSec)}`, turn.text, '');
    }
    return `${lines.join('\n')}\n`;
  }

  private tryAppleIntelligenceNotes(transcriptMarkdown: string): string | null {
    const addon = loadAmbientNativeAddon();
    if (!addon) return null;
    try {
      const avail = JSON.parse(addon.appleIntelligenceAvailabilityJson()) as { available?: boolean };
      if (!avail.available) return null;
      const instructions =
        'Synthesize the meeting transcript into concise Markdown notes in the same language as the transcript. Include ## Resumo, ## Decisões, and ## Próximos Passos. Never invent facts not in the transcript.';
      const reply = addon.cleanTranscriptAppleIntelligence(instructions, transcriptMarkdown.slice(0, 6_000), 0.15, 20_000).trim();
      return reply || null;
    } catch {
      return null;
    }
  }

  private async generateMeetingNotes(session: ActiveMeetingSession, transcriptMarkdown: string): Promise<string> {
    const fallback = [
      `# Notas — ${session.title}`,
      '',
      `- **Escopo de áudio:** ${session.scope.mode} (${session.scope.label})`,
      '',
      '## Resumo',
      '',
      '_Configure um modelo em Console › Models › Padrões (Limpeza de Transcrição) para gerar notas automáticas detalhadas._',
    ].join('\n');

    const signal = AbortSignal.timeout(45_000);
    const resolved = await this.contextFactory.resolveGlobalTextClient('transcriptCleanup', 'text_generation', { signal }).catch(() => null);
    if (!resolved) {
      const localNotes = this.tryAppleIntelligenceNotes(transcriptMarkdown);
      return localNotes ? `# Notas — ${session.title}\n\n${localNotes}\n` : `${fallback}\n`;
    }

    try {
      const response = await resolved.client.generateText({
        system:
          'Você sintetiza transcrições de reuniões em Markdown objetivo no mesmo idioma da reunião. Inclua: ## Resumo, ## Decisões, ## Próximos Passos e ## Capítulos (com timestamps). Nunca invente fatos ausentes na transcrição.',
        prompt: transcriptMarkdown.slice(0, 32_000),
        temperature: 0.2,
        maxOutputTokens: 1_200,
        signal,
      });
      const text = response.text?.trim();
      return text ? `# Notas — ${session.title}\n\n${text}\n` : `${fallback}\n`;
    } catch {
      const localNotes = this.tryAppleIntelligenceNotes(transcriptMarkdown);
      return localNotes ? `# Notas — ${session.title}\n\n${localNotes}\n` : `${fallback}\n`;
    }
  }

  private fireMeetingTrigger(recording: RecordingEntity, filePath: string, bundleDir: string): void {
    if (!this.fireEventTrigger) return;
    const context = [
      `Uma nova reunião foi gravada e transcrita no projeto ${recording.projectId}.`,
      `Nome: ${recording.name}`,
      `Duração: ${Math.round(recording.durationMs / 1000)}s`,
      `Escopo de áudio: ${recording.audioScope ?? 'isolado'}`,
      `Pasta do bundle da reunião: ${bundleDir}`,
      `Transcrição: ${join(bundleDir, 'transcript.md')}`,
      `Notas: ${join(bundleDir, 'notes.md')}`,
    ].join('\n');
    void this.fireEventTrigger
      .execute({ type: TriggerType.RECORDING_COMPLETE, projectId: recording.projectId, context, source: { recordingId: recording.id, filePath } })
      .catch(() => undefined);
  }
}
