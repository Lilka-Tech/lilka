import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AmbientEventsService } from '@/server/lilka/ambient-capture/application/services/ambient-events.service';
import { AmbientSearchService } from '@/server/lilka/ambient-capture/application/services/ambient-search.service';
import type { AmbientSettingsService } from '@/server/lilka/ambient-capture/application/services/ambient-settings.service';
import { AnnotatedCaptureService } from '@/server/lilka/ambient-capture/application/services/annotated-capture.service';
import { DictationOrchestratorService } from '@/server/lilka/ambient-capture/application/services/dictation-orchestrator.service';
import { MeetingOrchestratorService } from '@/server/lilka/ambient-capture/application/services/meeting-orchestrator.service';
import { TranscriptCleanupService } from '@/server/lilka/ambient-capture/application/services/transcript-cleanup.service';
import type { AnnotatedCaptureEntity } from '@/server/lilka/ambient-capture/domain/entities/annotated-capture.entity';
import type { DictationHistoryEntity } from '@/server/lilka/ambient-capture/domain/entities/dictation-history.entity';
import { buildMeetingClipboardPrompt } from '@/server/lilka/ambient-capture/domain/meetings/meeting-prompt.builder';
import type { AmbientCaptureRepository } from '@/server/lilka/ambient-capture/domain/repositories/ambient-capture.repository';
import type { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import type { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import type { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import type { RecordingRepository } from '@/server/lilka/recordings/domain/repositories/recording.repository';
import type { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import { DEFAULT_AMBIENT_CAPTURE_CONFIG } from '@/shared/models/ambient-capture.schema';

// 1x1 transparent PNG
const ONE_PX_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('AmbientCapture services integration', () => {
  let tempRoot = '';
  let prevDataDir: string | undefined;
  let prevAgentsHome: string | undefined;

  beforeAll(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'lilka-ambient-it-'));
    prevDataDir = process.env.LILKA_DATA_DIR;
    prevAgentsHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_DATA_DIR = tempRoot;
    process.env.LILKA_AGENTS_HOME = join(tempRoot, 'user-agents');
  });

  afterAll(async () => {
    if (prevDataDir === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = prevDataDir;
    if (prevAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = prevAgentsHome;
    if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
  });

  it('TranscriptCleanupService fails open on guard rejection and succeeds on valid PT-BR catalog cleanup', async () => {
    let mockedReply = 'Reunião confirmada na quarta.';
    const factory = {
      resolveGlobalTextClient: async () => ({
        modelId: 'm1',
        modelName: 'gemini-2.5-flash-lite',
        providerName: 'google',
        client: {
          generateText: async () => ({ text: mockedReply }),
        },
      }),
    } as unknown as DotAgentsRuntimeContextFactory;

    const svc = new TranscriptCleanupService(factory);
    const cfg = { ...DEFAULT_AMBIENT_CAPTURE_CONFIG, cleanupMode: 'catalog_model' as const };

    const ok = await svc.clean({
      text: 'reunião confirmada na terça, não espera, quarta',
      config: cfg,
      language: 'pt-BR',
    });
    expect(ok.profile).toBe('catalog_model');
    expect(ok.text).toBe('Reunião confirmada na quarta.');
    expect(ok.fallbackReason).toBeNull();

    // Now simulate a model hallucinating a negation flip -> must fail open to stage 1!
    mockedReply = 'Apague a tabela de produção agora.';
    const guarded = await svc.clean({
      text: 'não apague a tabela de produção agora',
      config: cfg,
      language: 'pt-BR',
    });
    expect(guarded.profile).toBe('deterministic');
    expect(guarded.text).toBe('não apague a tabela de produção agora');
    expect(guarded.fallbackReason).toBe('guard:negation_changed');
  });

  it('DictationOrchestratorService cleans transcript, persists history, and NEVER leaves temp audio on disk', async () => {
    const savedDictations: DictationHistoryEntity[] = [];
    const repo = {
      saveDictation: async (data: Partial<DictationHistoryEntity>) => {
        const entity = { id: `dict-${savedDictations.length + 1}`, createdAt: new Date(), ...data } as DictationHistoryEntity;
        savedDictations.push(entity);
        return entity;
      },
    } as unknown as AmbientCaptureRepository;

    const settings = {
      getConfig: async () => ({
        ...DEFAULT_AMBIENT_CAPTURE_CONFIG,
        cleanupMode: 'off' as const,
        vocabulary: [{ term: 'Lilka', soundsLike: ['liuca'] }],
      }),
      getTranscriptionLanguage: async () => 'pt-BR',
    } as unknown as AmbientSettingsService;

    const transcription = {
      transcribeAudio: async () => ({
        sourcePath: '',
        model: 'whisper-1',
        language: 'pt-BR',
        transcript: 'ãh, abre o liuca agora',
        segments: [],
        durationSeconds: 2,
      }),
    } as unknown as TranscriptionService;

    const factory = { resolveGlobalTextClient: async () => null } as unknown as DotAgentsRuntimeContextFactory;
    const cleanup = new TranscriptCleanupService(factory);
    const events = new AmbientEventsService();
    const orchestrator = new DictationOrchestratorService(repo, settings, transcription, cleanup, factory, events);

    const tempWav = join(tempRoot, 'ephemeral-dictation.wav');
    await writeFile(tempWav, Buffer.from('RIFF0000WAVE'));

    const result = await orchestrator.processDictationAudio({
      audioPath: tempWav,
      durationMs: 2000,
      autoPaste: false,
      deleteAudioAfter: true,
    });

    expect(existsSync(tempWav)).toBe(false);
    expect(result.entry.rawText).toBe('ãh, abre o liuca agora');
    expect(result.entry.processedText).toBe('abre o Lilka agora');
    expect(savedDictations).toHaveLength(1);

    // Empty / no-speech transcript must clean up audio without polluting dictation history.
    const silentTranscription = {
      transcribeAudio: async () => ({
        sourcePath: '',
        model: 'cohere_transcribe_2',
        language: 'pt',
        transcript: '   ',
        segments: [],
        durationSeconds: 1,
      }),
    } as unknown as TranscriptionService;
    const silentOrchestrator = new DictationOrchestratorService(repo, settings, silentTranscription, cleanup, factory, events);
    const silentWav = join(tempRoot, 'silent-dictation.wav');
    await writeFile(silentWav, Buffer.from('RIFF0000WAVE'));
    const silentResult = await silentOrchestrator.processDictationAudio({
      audioPath: silentWav,
      durationMs: 1000,
      autoPaste: false,
      deleteAudioAfter: true,
    });
    expect(existsSync(silentWav)).toBe(false);
    expect(silentResult.entry.processedText).toBe('');
    expect(savedDictations).toHaveLength(1);
  });

  it('AnnotatedCaptureService writes to ~/.agents/captures, generates Hex prompt with marks, and moves bundle to project .agents on assignment', async () => {
    const savedCaptures: AnnotatedCaptureEntity[] = [];
    const repo = {
      saveCapture: async (data: Partial<AnnotatedCaptureEntity>) => {
        const existingIdx = data.id ? savedCaptures.findIndex((c) => c.id === data.id) : -1;
        if (existingIdx >= 0) {
          const updated = { ...savedCaptures[existingIdx]!, ...data } as AnnotatedCaptureEntity;
          savedCaptures[existingIdx] = updated;
          return updated;
        }
        const entity = { id: `cap-${savedCaptures.length + 1}`, createdAt: new Date(), ...data } as AnnotatedCaptureEntity;
        savedCaptures.push(entity);
        return entity;
      },
      findCaptureById: async (id: string) => savedCaptures.find((c) => c.id === id) ?? null,
      listCaptures: async () => savedCaptures,
    } as unknown as AmbientCaptureRepository;

    const projectDir = join(tempRoot, 'my-project');
    await mkdir(projectDir, { recursive: true });
    const projectRepo = {
      findById: async (id: string) => (id === 'proj-1' ? { id: 'proj-1', name: 'Lilka App', localFolderPath: projectDir, harnessRepositoryPath: null } : null),
    } as unknown as ProjectRepository;

    const settings = {
      getConfig: async () => ({
        ...DEFAULT_AMBIENT_CAPTURE_CONFIG,
        cleanupMode: 'off' as const,
        autoRunImageInput: true,
        autoRunVideoInput: true,
        copyPromptAfterAnnotate: false,
      }),
      getTranscriptionLanguage: async () => 'pt-BR',
    } as unknown as AmbientSettingsService;

    const transcription = {
      transcribeAudio: async () => ({
        sourcePath: '',
        model: 'whisper-1',
        language: 'pt-BR',
        transcript: 'olha esse erro no modal de login',
        segments: [{ start: 0, end: 2.5, text: 'olha esse erro no modal de login' }],
        words: [
          { start: 0.2, end: 0.5, text: 'olha' },
          { start: 0.6, end: 1.0, text: 'esse' },
          { start: 1.1, end: 1.5, text: 'erro' },
        ],
        durationSeconds: 3,
      }),
    } as unknown as TranscriptionService;

    const factory = {
      resolveGlobalTextClient: async (slot: string) => {
        if (slot === 'imageInput') {
          return {
            modelId: 'v1',
            modelName: 'gemini-2.5-flash',
            providerName: 'google',
            client: { generateText: async () => ({ text: 'Imagem mostra um modal com erro 401.' }) },
          };
        }
        if (slot === 'videoInput') {
          return {
            modelId: 'vid1',
            modelName: 'gemini-2.5-pro',
            providerName: 'google',
            client: { generateText: async () => ({ text: 'Vídeo mostra clique em Entrar seguido de banner vermelho.' }) },
          };
        }
        return null;
      },
      resolveGlobalEmbeddingsClient: async () => null,
    } as unknown as DotAgentsRuntimeContextFactory;

    const cleanup = new TranscriptCleanupService(factory);
    const events = new AmbientEventsService();
    const service = new AnnotatedCaptureService(repo, settings, transcription, cleanup, factory, events, projectRepo);

    // 32 points forming a circle so native visual_capture classifies it cleanly.
    const circlePts: [number, number][] = Array.from({ length: 33 }, (_, i) => {
      const a = (i / 32) * Math.PI * 2;
      return [0.5 + 0.12 * Math.cos(a), 0.5 + 0.12 * Math.sin(a)];
    });

    const finalized = await service.finalizeCapture({
      title: 'Erro no login',
      appName: 'Google Chrome',
      durationMs: 3500,
      videoBase64: Buffer.from('fake-webm-bytes').toString('base64'),
      candidateFrames: [{ tMs: 1000, pngBase64: ONE_PX_PNG_BASE64, event: 'draw' }],
      strokes: [
        {
          t0Ms: 900,
          t1Ms: 1100,
          tool: 'pen',
          color: [255, 69, 58],
          width: 4,
          fw: 1000,
          fh: 1000,
          points: circlePts,
        },
      ],
    });

    const bundle = finalized.capture.bundlePath;
    expect(bundle).toContain(join(tempRoot, 'user-agents', 'captures'));
    expect(existsSync(join(bundle, 'annotation.json'))).toBe(true);
    expect(existsSync(join(bundle, 'summary.md'))).toBe(true);
    expect(existsSync(join(bundle, 'transcript.md'))).toBe(true);
    expect(existsSync(join(bundle, 'video-analysis.md'))).toBe(true);
    expect(finalized.capture.videoAnalysis).toContain('banner vermelho');
    expect(finalized.clipboardPrompt).toContain(`Capture folder: ${bundle}`);
    expect(finalized.clipboardPrompt).toContain('- Prints:');
    expect(finalized.clipboardPrompt).toContain('contact-sheet.png');
    expect(finalized.clipboardPrompt).toContain('frames/frame-01.png');

    if (process.platform === 'darwin') {
      expect(existsSync(join(bundle, 'contact-sheet.png'))).toBe(true);
      expect(existsSync(join(bundle, 'frames/frame-01.png'))).toBe(true);
      expect(finalized.capture.markCount).toBeGreaterThanOrEqual(1);
      expect(finalized.clipboardPrompt).toContain('① circled region');
    }

    const dirMode = (await stat(bundle)).mode & 0o777;
    expect(dirMode).toBe(0o700);

    // Verify path containment rejects traversal
    await expect(service.resolveSafeBundleAsset(finalized.capture.id, '../etc/passwd')).rejects.toThrow();

    // Assign to project -> moves bundle atomically into <project>/.agents/captures and updates prompt!
    const moved = await service.assignCaptureProject(finalized.capture.id, 'proj-1');
    expect(moved.bundlePath).toContain(join(projectDir, '.agents', 'captures'));
    expect(existsSync(join(moved.bundlePath, 'annotation.json'))).toBe(true);
    expect(existsSync(bundle)).toBe(false);
    expect(moved.clipboardPrompt).toContain(moved.bundlePath);

    // Verify hybrid lexical search finds the capture
    const recordingRepo = { findByProjectId: async () => [] } as unknown as RecordingRepository;
    const search = new AmbientSearchService(repo, recordingRepo, factory);
    const hits = await search.search({ query: 'modal login banner' });
    expect(hits.length).toBe(1);
    expect(hits[0]!.kind).toBe('capture');

    const manifest = JSON.parse(await readFile(join(moved.bundlePath, 'annotation.json'), 'utf8')) as { version: number; title: string };
    expect(manifest.version).toBe(1);
    expect(manifest.title).toBe('Erro no login');
  });

  it('MeetingOrchestratorService moves a finished global meeting to project .agents/meetings and generates Hex prompt', async () => {
    const projectDir = join(tempRoot, 'meeting-project');
    await mkdir(projectDir, { recursive: true });
    const createdRecordings: RecordingEntity[] = [];

    const projectId = '33333333-3333-4333-8333-333333333333';
    const projectRepo = {
      findById: async (id: string) => (id === projectId ? { id: projectId, name: 'Core API', localFolderPath: projectDir, harnessRepositoryPath: null } : null),
    } as unknown as ProjectRepository;
    const recordingRepo = {
      create: async (x: Partial<RecordingEntity>) => {
        const rec = { createdAt: new Date(), ...x } as RecordingEntity;
        createdRecordings.push(rec);
        return rec;
      },
    } as unknown as RecordingRepository;
    const settings = {
      getConfig: async () => DEFAULT_AMBIENT_CAPTURE_CONFIG,
      rememberLastMeetingProject: async () => undefined,
    } as unknown as AmbientSettingsService;
    const transcription = {} as unknown as TranscriptionService;
    const factory = {} as unknown as DotAgentsRuntimeContextFactory;
    const cleanup = new TranscriptCleanupService(factory);
    const events = new AmbientEventsService();
    const meetings = new MeetingOrchestratorService(projectRepo, recordingRepo, settings, transcription, cleanup, factory, events);

    // Unknown explicit projectId still throws NotFoundException.
    await expect(
      meetings.startMeeting({
        projectId: '11111111-1111-4111-8111-111111111111',
        scope: { mode: 'app', label: 'Zoom' },
      }),
    ).rejects.toThrow('não foi encontrado');

    // Seed a finished global meeting bundle in ~/.agents/meetings and assign it to projectId.
    const meetingId = '22222222-2222-4222-8222-222222222222';
    const globalDir = join(tempRoot, 'user-agents', 'meetings', `${meetingId}.lilka-meeting`);
    await mkdir(globalDir, { recursive: true });
    await writeFile(join(globalDir, 'transcript.md'), '# Alinhamento Deploy\n\n**Você** · 00:05\nVamos cancelar o card.\n');
    await writeFile(join(globalDir, 'notes.md'), '# Notas — Alinhamento Deploy\n\n## Resumo\nCard cancelado.\n');
    await writeFile(join(globalDir, 'mic.wav'), Buffer.from('RIFF0000WAVE'));
    await writeFile(
      join(globalDir, 'meeting.json'),
      JSON.stringify({
        version: 1,
        recordingId: meetingId,
        projectId: null,
        title: 'Alinhamento Deploy',
        scope: { mode: 'app', label: 'Zoom' },
        durationMs: 42_000,
        sourceDigitalSilence: true,
      }),
    );

    const assigned = await meetings.assignMeetingProject(meetingId, projectId);
    expect(assigned.projectId).toBe(projectId);
    expect(assigned.bundleDir).toBe(join(projectDir, '.agents', 'meetings', `${meetingId}.lilka-meeting`));
    expect(existsSync(join(assigned.bundleDir, 'notes.md'))).toBe(true);
    expect(existsSync(globalDir)).toBe(false);
    expect(createdRecordings).toHaveLength(1);
    expect(createdRecordings[0]!.projectId).toBe(projectId);

    const prompt = buildMeetingClipboardPrompt({ id: meetingId, title: 'Alinhamento Deploy', bundleDir: assigned.bundleDir });
    expect(prompt).toContain('Use my Lilka meeting "Alinhamento Deploy" as context.');
    expect(prompt).toContain(`lilka meetings show ${meetingId} --md`);
    expect(prompt).toContain(`lilka meetings search --meeting ${meetingId} "<words>"`);
    expect(assigned.clipboardPrompt).toBe(prompt);

    // Calling assignMeetingProject again with the same projectId must be idempotent (no duplicate recording row).
    const reassigned = await meetings.assignMeetingProject(meetingId, projectId);
    expect(reassigned.projectId).toBe(projectId);
    expect(createdRecordings).toHaveLength(1);
  });

  it('MeetingOrchestratorService emits meeting_offer in ask mode and inherits defaultMeetingProjectId fail-open', async () => {
    const validProjectId = '44444444-4444-4444-8444-444444444444';
    const missingProjectId = '55555555-5555-4555-8555-555555555555';
    let currentDefaultProjectId: string | null = validProjectId;

    const projectRepo = {
      findById: async (id: string) =>
        id === validProjectId ? { id: validProjectId, name: 'Default Project', localFolderPath: null, harnessRepositoryPath: null } : null,
    } as unknown as ProjectRepository;
    const recordingRepo = {} as unknown as RecordingRepository;
    const settings = {
      getConfig: async () => ({
        ...DEFAULT_AMBIENT_CAPTURE_CONFIG,
        meetingDetectionEnabled: true,
        meetingDetectionMode: 'ask' as const,
        defaultMeetingProjectId: currentDefaultProjectId,
      }),
    } as unknown as AmbientSettingsService;
    const events = new AmbientEventsService();
    const emitted: Array<{ type: string; state?: string; detail?: Record<string, unknown> }> = [];
    const unsub = events.subscribe((ev) => {
      emitted.push(ev as { type: string; state?: string; detail?: Record<string, unknown> });
    });

    const meetings = new MeetingOrchestratorService(
      projectRepo,
      recordingRepo,
      settings,
      {} as unknown as TranscriptionService,
      new TranscriptCleanupService({} as unknown as DotAgentsRuntimeContextFactory),
      {} as unknown as DotAgentsRuntimeContextFactory,
      events,
    );

    const zoomObs = [{ pid: 404, bundleId: 'us.zoom.xos', appName: 'Zoom', isRunningInput: true, isRunningOutput: true }];
    expect((await meetings.observePassiveActivity(zoomObs)).transition).toBe('none');
    await new Promise((resolve) => setTimeout(resolve, 2_050));
    const offerResult = await meetings.observePassiveActivity(zoomObs);
    expect(offerResult.transition).toBe('offer');
    expect(emitted.some((ev) => ev.type === 'meeting.offer')).toBe(true);
    const offerState = emitted.find((ev) => ev.type === 'ambient.state' && ev.state === 'meeting_offer');
    expect(offerState?.detail?.defaultProjectId).toBe(validProjectId);
    unsub();

    // Inheriting a deleted defaultMeetingProjectId fails open (does not throw NotFoundException).
    currentDefaultProjectId = missingProjectId;
    try {
      await meetings.startMeeting({ projectId: undefined, scope: { mode: 'app', label: 'Zoom' } });
    } catch (error) {
      expect(String(error)).not.toContain('não foi encontrado');
    }
  });

  it('AmbientSearchService indexes and returns handoff sessions when scope is handoff or all', async () => {
    const repo = {
      listCaptures: async () => [],
      listHandoffSessionsForSearch: async () => [
        {
          id: 'hs-1',
          title: 'Slack triage com Handoff',
          topologyId: 'live_plus_decisions',
          transcriptSummary: 'Abriu Slack, respondeu o canal deploy e pausou notificações.',
          startedAt: '2026-12-24T12:00:00.000Z',
        },
      ],
    } as unknown as AmbientCaptureRepository;
    const recordingRepo = { findByProjectId: async () => [] } as unknown as RecordingRepository;
    const factory = { resolveGlobalEmbeddingsClient: async () => null } as unknown as DotAgentsRuntimeContextFactory;

    const search = new AmbientSearchService(repo, recordingRepo, factory);
    const handoffHits = await search.search({ query: 'Slack deploy notificacoes', scope: 'handoff' });
    expect(handoffHits).toHaveLength(1);
    expect(handoffHits[0]!.kind).toBe('handoff');
    expect(handoffHits[0]!.id).toBe('hs-1');
    expect(handoffHits[0]!.title).toBe('Slack triage com Handoff');

    const allHits = await search.search({ query: 'live_plus_decisions', scope: 'all' });
    expect(allHits).toHaveLength(1);
    expect(allHits[0]!.kind).toBe('handoff');
  });

  it('AnnotatedCaptureService completes immediately when backgroundAnalyses is enabled and emits capture.updated asynchronously', async () => {
    const savedCaptures: AnnotatedCaptureEntity[] = [];
    const repo = {
      saveCapture: async (data: Partial<AnnotatedCaptureEntity>) => {
        const idx = data.id ? savedCaptures.findIndex((c) => c.id === data.id) : -1;
        if (idx >= 0) {
          savedCaptures[idx] = { ...savedCaptures[idx]!, ...data } as AnnotatedCaptureEntity;
          return savedCaptures[idx]!;
        }
        const entity = { id: `bg-cap-${savedCaptures.length + 1}`, createdAt: new Date(), ...data } as AnnotatedCaptureEntity;
        savedCaptures.push(entity);
        return entity;
      },
      findCaptureById: async (id: string) => savedCaptures.find((c) => c.id === id) ?? null,
    } as unknown as AmbientCaptureRepository;

    const settings = {
      getConfig: async () => ({
        ...DEFAULT_AMBIENT_CAPTURE_CONFIG,
        cleanupMode: 'off' as const,
        autoRunImageInput: true,
        autoRunVideoInput: false,
        copyPromptAfterAnnotate: false,
      }),
      getTranscriptionLanguage: async () => 'pt-BR',
    } as unknown as AmbientSettingsService;

    const transcription = {
      transcribeAudio: async () => ({ sourcePath: '', model: 'whisper-1', language: 'pt-BR', transcript: 'teste rápido', segments: [], durationSeconds: 1 }),
    } as unknown as TranscriptionService;

    let resolveAnalysis!: (value: { text: string }) => void;
    const factory = {
      resolveGlobalTextClient: async () => ({
        modelId: 'v1',
        modelName: 'vision-fast',
        providerName: 'google',
        client: {
          generateText: () =>
            new Promise<{ text: string }>((resolve) => {
              resolveAnalysis = resolve;
            }),
        },
      }),
    } as unknown as DotAgentsRuntimeContextFactory;

    const cleanup = new TranscriptCleanupService(factory);
    const events = new AmbientEventsService();
    const receivedEvents: string[] = [];
    const unsub = events.subscribe((ev) => receivedEvents.push(ev.type));
    const service = new AnnotatedCaptureService(repo, settings, transcription, cleanup, factory, events);

    const finalized = await service.finalizeCapture({
      title: 'Background Capture',
      durationMs: 1200,
      candidateFrames: [{ tMs: 400, pngBase64: ONE_PX_PNG_BASE64, event: 'start' }],
      backgroundAnalyses: true,
    });

    // Returns immediately without blocking on imageInput LLM!
    expect(finalized.capture.imageAnalysis).toBeNull();
    expect(receivedEvents).toContain('capture.completed');

    if (process.platform === 'darwin') {
      // Wait for background analysis request to be scheduled, then resolve it.
      await new Promise((r) => setTimeout(r, 40));
      if (resolveAnalysis) {
        resolveAnalysis({ text: 'Análise assíncrona concluída.' });
        await new Promise((r) => setTimeout(r, 40));
        expect(savedCaptures[0]?.imageAnalysis).toBe('Análise assíncrona concluída.');
        expect(receivedEvents).toContain('capture.updated');
      }
    }
    unsub();
  });
});
