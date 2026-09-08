import { exec, execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { desktopCapturer, powerMonitor, systemPreferences } from 'electron';
import type { HistoryPolicy } from '@/server/lilka/memories/domain/history.types';
import type { CapturedHistory } from '@/server/lilka/memories/domain/services/history.service';
import { captureAllowed } from '@/server/lilka/memories/domain/services/history-policy';
import { LinuxAccessibilityProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/linux-accessibility.provider';
import { MacAccessibilityProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/mac-accessibility.provider';
import { WindowsAccessibilityProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/windows-accessibility.provider';
import { historySegmentIdentity } from '@/server/shared/helpers/history-segment-identity';
import { historyCaptureCapabilities } from '@/server/shared/schemas/history-capture-capabilities';
import { type HistoryCaptureStatus, HistoryCaptureStatusSchema } from '@/server/shared/schemas/history-capture-status.schema';
import { historyAccessibilityPolicy, historyAccessibilityTextCapture } from './history-accessibility-policy';
import { HistoryDesktopSpool } from './history-desktop-spool';
import { historyLinuxContext } from './history-linux-context';
import { historyMacBrowserOrigin } from './history-mac-browser-context';
import { historyMacContext, isLilkaCaptureContext } from './history-mac-context';
import { historyMacDocumentPath } from './history-mac-document';
import { HistorySegmentBuffer } from './history-segment-buffer';
import { HistoryStatusOutbox } from './history-status-outbox';
import { historyWindowsContext } from './history-windows-context';

type Configuration = { principalId: string; deviceId: string; version: number; policy: HistoryPolicy };

/** Capture has no input/control capabilities and never exposes its transport token to renderer code. */
export class HistoryObserver {
  private timer?: ReturnType<typeof setInterval>;
  private disposed = false;
  private surface: string | null = null;
  private blocked = false;
  private busy = false;
  private sequence = 0;
  private sessionId = randomUUID();
  private lastHash = '';
  private lastStatusKey = '';
  private pendingStatus?: { key: string; event: HistoryCaptureStatus };
  private statusDeliveryError = false;
  private principalId: string | null = null;
  private state = 'paused';
  private captureGeneration = 0;
  private lastSampleAt = Number.NEGATIVE_INFINITY;
  private pendingRequest?: AbortController;
  private readonly segment = new HistorySegmentBuffer();
  private recoveredAuthority: string | null = null;
  private retentionAuthority: string | null = null;
  private lastRetentionAt = Number.NEGATIVE_INFINITY;
  private lastOfflineRetentionAt = Number.NEGATIVE_INFINITY;
  private readonly lock = () => {
    this.captureGeneration++;
    this.blocked = true;
    this.pendingRequest?.abort();
    this.state = 'paused';
  };
  private readonly unlock = () => {
    this.blocked = false;
  };

  constructor(
    private readonly baseUrl: string,
    private readonly token: string | undefined,
    private readonly dataDirectory: string,
    private readonly spool = new HistoryDesktopSpool(dataDirectory),
    private readonly statusOutbox = new HistoryStatusOutbox(dataDirectory),
  ) {}
  start(): void {
    // One observer belongs to one desktop session. Repeated bootstrap calls
    // must not leak polling timers or power listeners; disposal is terminal.
    if (this.timer || this.disposed) return;
    powerMonitor.on('lock-screen', this.lock);
    powerMonitor.on('suspend', this.lock);
    powerMonitor.on('unlock-screen', this.unlock);
    powerMonitor.on('resume', this.unlock);
    // Poll consent at the smallest supported sample interval; expensive screen
    // perception is independently gated by the current configured interval.
    this.timer = setInterval(() => {
      void this.sample();
    }, 5_000);
    this.timer.unref();
  }
  stop(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.captureGeneration++;
    this.state = 'paused';
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.surface = null;
    this.blocked = true;
    this.pendingRequest?.abort();
    this.segment.clear();
    powerMonitor.removeListener('lock-screen', this.lock);
    powerMonitor.removeListener('suspend', this.lock);
    powerMonitor.removeListener('unlock-screen', this.unlock);
    powerMonitor.removeListener('resume', this.unlock);
  }
  selectSurface(id: string | null): void {
    if (this.disposed) return;
    this.captureGeneration++;
    this.pendingRequest?.abort();
    this.surface = id;
    this.lastHash = '';
    this.lastSampleAt = Number.NEGATIVE_INFINITY;
    // Surface selection is not capture consent and must not override lock state.
    this.state = this.state === 'disabled' ? 'disabled' : this.blocked || !id ? 'paused' : 'waiting';
  }
  status() {
    return {
      state: this.state,
      surfaceId: this.surface,
      pendingEvents: this.segment.size,
      statusDeliveryError: this.statusDeliveryError,
      capabilities: historyCaptureCapabilities(process.platform, process.env.XDG_SESSION_TYPE),
    };
  }

  private async reportStatus(config: Configuration): Promise<void> {
    if (this.disposed || !config.policy.enabled || this.principalId !== config.principalId) return;
    const event = HistoryCaptureStatusSchema.safeParse({
      id: randomUUID(),
      deviceId: config.deviceId,
      sessionId: this.sessionId,
      policyVersion: config.version,
      observedAt: new Date().toISOString(),
      state: this.state,
    });
    if (!event.success) return;
    const key = JSON.stringify([config.principalId, config.deviceId, config.version, this.sessionId, this.state]);
    let stagingFailed = false;
    if (key !== this.lastStatusKey) {
      // Keep identity and observed time through ambiguous local write failures.
      if (this.pendingStatus?.key !== key) this.pendingStatus = { key, event: event.data };
      try {
        await this.statusOutbox.stage(config.principalId, this.pendingStatus.event, Date.now(), config.policy.maxBytes);
        this.lastStatusKey = key;
        this.pendingStatus = undefined;
      } catch {
        stagingFailed = true;
      }
    }
    if (this.blocked) {
      if (stagingFailed) throw new Error('Capture status staging failed');
      return;
    }
    await this.statusOutbox.drain(config.principalId, config.deviceId, config.version, async (pending) => {
      if (this.disposed || this.blocked || this.principalId !== config.principalId) return null;
      const response = await this.request('status', pending);
      if (!response.ok) throw new Error('Capture status delivery failed');
      const receipt = (await response.json()) as { id?: string };
      if (receipt.id !== pending.id) throw new Error('Capture status receipt mismatch');
      return { id: receipt.id };
    });
    if (stagingFailed) throw new Error('Capture status staging failed');
  }

  private flushSegment(): Promise<boolean> {
    const principalId = this.principalId;
    return this.segment.flush(async (events) => (principalId ? this.sendPersistedSegment(principalId, events) : false));
  }
  private async sendPersistedSegment(principalId: string, events: CapturedHistory[]): Promise<boolean> {
    if (this.blocked) return false;
    const expectedSegmentId = historySegmentIdentity(principalId, events).segmentId;
    const response = await this.request('segments', { events });
    if (!response.ok) return false;
    const receipt = (await response.json()) as { segmentId?: string; sourceIds?: string[] };
    if (
      receipt.segmentId !== expectedSegmentId ||
      !Array.isArray(receipt.sourceIds) ||
      receipt.sourceIds.length !== events.length ||
      receipt.sourceIds.some((id) => !/^[a-f0-9-]{36}$/.test(id))
    )
      return false;
    for (const event of events) await this.spool.acknowledge(principalId, event);
    return true;
  }
  private async recoverPending(config: Configuration): Promise<boolean> {
    const generation = this.captureGeneration;
    const obsolete = () => this.blocked || generation !== this.captureGeneration;
    const authority = JSON.stringify([config.principalId, config.deviceId, config.version]);
    if (this.recoveredAuthority === authority) return true;
    this.segment.clear();
    const pending = await this.spool.recover(config.principalId, config.deviceId, config.version);
    if (obsolete()) return false;
    const recovered = new HistorySegmentBuffer();
    let session: string | null = null;
    const flush = () => recovered.flush((events) => this.sendPersistedSegment(config.principalId, events));
    for (const event of pending) {
      const originalHash = await this.spool.expiredImageHash(config.principalId, event);
      if (obsolete()) return false;
      if (originalHash) {
        const response = await this.request('receipts', {
          deviceId: event.deviceId,
          sessionId: event.sessionId,
          sequence: event.sequence,
          hashes: [originalHash, createHash('sha256').update(JSON.stringify(event)).digest('hex')],
        });
        if (!response.ok) return false;
        const receipt = (await response.json()) as { received?: boolean; conflict?: boolean };
        if (receipt.conflict !== false || typeof receipt.received !== 'boolean') return false;
        if (receipt.received) {
          await this.spool.acknowledge(config.principalId, event);
          continue;
        }
      }
      if ((session && event.sessionId !== session) || !recovered.append(event, performance.now(), config.policy.segmentSeconds)) {
        if (!(await flush()) || !recovered.append(event, performance.now(), config.policy.segmentSeconds)) return false;
      }
      session = event.sessionId;
    }
    if (obsolete() || !(await flush())) return false;
    if (obsolete()) return false;
    this.recoveredAuthority = authority;
    return true;
  }

  private async request(path: string, body?: unknown): Promise<Response> {
    const generation = this.captureGeneration;
    if (this.blocked) throw new Error('History observer is paused');
    let token = this.token;
    if (!token) {
      const file = await open(join(this.dataDirectory, 'computer-history', '.runtime', 'bridge.json'), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const metadata = await file.stat();
        if (metadata.size > 4096 || (process.getuid && metadata.uid !== process.getuid())) throw new Error('Invalid capture credential owner');
        const bridge = JSON.parse(await file.readFile('utf8')) as { token: string; port: number };
        if (!/^[a-f0-9]{64}$/.test(bridge.token) || Number(new URL(this.baseUrl).port) !== bridge.port)
          throw new Error('Capture credential does not match server');
        token = bridge.token;
      } finally {
        await file.close();
      }
    }
    // Consent polling and durable delivery are not screen perception. Recovery
    // must work after restart before the user selects a new capture surface.
    if (this.blocked || generation !== this.captureGeneration) throw new Error('History observer changed before request');
    // sample() separately requires an explicit surface before collecting data.
    if (this.blocked) throw new Error('Capture paused');
    const controller = new AbortController();
    this.pendingRequest = controller;
    try {
      return await fetch(`${this.baseUrl}/history-capture/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-lilka-history-token': token, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      });
    } finally {
      if (this.pendingRequest === controller) this.pendingRequest = undefined;
    }
  }

  private async sample(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const generation = this.captureGeneration;
    const obsolete = () => generation !== this.captureGeneration || this.blocked;
    let admitted: Configuration | undefined;
    try {
      if (performance.now() - this.lastOfflineRetentionAt >= 60_000) {
        if (await this.spool.expireOffline()) {
          this.segment.clear();
          this.recoveredAuthority = null;
        }
        this.lastOfflineRetentionAt = performance.now();
      }
      if (this.blocked) return;
      const response = await this.request('configuration');
      if (!response.ok) {
        this.state = 'unavailable';
        return;
      }
      const config = (await response.json()) as Configuration;
      if (obsolete()) return;
      if (this.principalId && this.principalId !== config.principalId) {
        this.selectSurface(null);
        this.segment.clear();
        this.recoveredAuthority = null;
        this.principalId = null;
        this.sequence = 0;
        this.sessionId = randomUUID();
        return;
      }
      this.principalId = config.principalId;
      admitted = config;
      if (this.segment.authorize(config.principalId, config.deviceId, config.version)) {
        this.lastHash = '';
        this.recoveredAuthority = null;
      }
      const retentionAuthority = JSON.stringify([config.principalId, config.version]);
      if (this.retentionAuthority !== retentionAuthority || performance.now() - this.lastRetentionAt >= 60_000) {
        if (this.retentionAuthority !== retentionAuthority) await this.spool.saveRetentionPolicy(config.principalId, config.policy);
        if (await this.spool.expire(config.principalId, config.policy)) {
          this.segment.clear();
          this.recoveredAuthority = null;
        }
        await this.statusOutbox.expire(config.principalId, config.policy.textDays);
        this.retentionAuthority = retentionAuthority;
        this.lastRetentionAt = performance.now();
      }
      if (!config.policy.enabled) {
        this.segment.clear();
        this.recoveredAuthority = null;
        this.lastHash = '';
        this.state = 'disabled';
        return;
      }
      if (!(await this.recoverPending(config))) {
        if (!obsolete()) this.state = 'error';
        return;
      }
      if (obsolete()) return;
      if (this.segment.due(performance.now(), config.policy.segmentSeconds) && !(await this.flushSegment())) {
        this.state = 'error';
        return;
      }
      if (powerMonitor.getSystemIdleTime() >= config.policy.idleSeconds || powerMonitor.getSystemIdleState(config.policy.idleSeconds) === 'locked') {
        this.state = 'paused';
        return;
      }
      if (this.blocked || !this.surface) return;
      const monotonicNow = performance.now();
      if (monotonicNow - this.lastSampleAt < config.policy.sampleSeconds * 1000) return;
      this.lastSampleAt = monotonicNow;
      if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
        this.state = 'permission-required';
        return;
      }
      const surfaceId = this.surface;
      const readWindowContext =
        process.platform === 'darwin'
          ? historyMacContext
          : process.platform === 'win32'
            ? historyWindowsContext
            : process.platform === 'linux'
              ? historyLinuxContext
              : null;
      const nativeContext = readWindowContext && surfaceId.startsWith('window:') ? await readWindowContext(surfaceId) : null;
      if (readWindowContext && surfaceId.startsWith('window:') && !nativeContext) {
        this.state = 'paused';
        return;
      }
      if (nativeContext && isLilkaCaptureContext(nativeContext)) {
        this.state = 'paused';
        return;
      }
      if (nativeContext && config.policy.excludedApps.includes(nativeContext.appId)) {
        this.state = 'paused';
        return;
      }
      if (surfaceId.startsWith('screen:') && config.policy.excludedApps.length) {
        this.state = 'unavailable';
        return;
      }
      const browserOrigin = process.platform === 'darwin' && nativeContext ? await historyMacBrowserOrigin(nativeContext) : null;
      if (obsolete()) return;
      // Unknown identity cannot bypass domain exclusions (including whole screens).
      if (config.policy.excludedDomains.length && !browserOrigin) {
        this.state = 'unavailable';
        return;
      }
      if (
        !captureAllowed(config.policy, {
          appId: nativeContext?.appId,
          url: browserOrigin ?? undefined,
          locked: false,
          suspended: false,
          idleSeconds: 0,
          containsUnredactedSensitiveContent: false,
        })
      ) {
        this.state = 'paused';
        return;
      }
      const canonicalPath = process.platform === 'darwin' && nativeContext ? await historyMacDocumentPath(surfaceId, nativeContext) : null;
      if (obsolete()) return;
      const sources = await desktopCapturer.getSources({
        types: [surfaceId.startsWith('window:') ? 'window' : 'screen'],
        thumbnailSize: { width: 1600, height: 1000 },
      });
      if (obsolete()) return;
      const source = sources.find((item) => item.id === surfaceId);
      if (!source || source.thumbnail.isEmpty()) {
        this.state = 'unavailable';
        return;
      }
      const linuxBinding =
        process.platform === 'linux' && nativeContext && 'title' in nativeContext && typeof nativeContext.title === 'string'
          ? { pid: nativeContext.pid, title: nativeContext.title }
          : undefined;
      if (linuxBinding && linuxBinding.title !== source.name) {
        this.state = 'paused';
        return;
      }
      if (/lilka/i.test(source.name) || config.policy.excludedApps.includes(source.name)) {
        this.state = 'paused';
        return;
      }
      const ax =
        process.platform === 'darwin'
          ? await new MacAccessibilityProvider(promisify(exec)).getTree(undefined, 8)
          : process.platform === 'win32'
            ? await new WindowsAccessibilityProvider(promisify(execFile)).getTree(undefined, 8)
            : linuxBinding
              ? await new LinuxAccessibilityProvider(promisify(execFile)).getTree(undefined, 8, linuxBinding)
              : null;
      // A known incomplete scan must not silently become an image-only event:
      // a password field may lie beyond the collection budget.
      if (ax && !ax.ok && ax.coverageIncomplete) {
        this.state = 'unavailable';
        return;
      }
      const { tree, sensitive } = historyAccessibilityPolicy(ax, source.name);
      if (obsolete()) return;
      if (sensitive) {
        this.state = 'paused';
        return;
      }
      const textCapture = tree ? historyAccessibilityTextCapture(tree) : { text: '', limitReached: false };
      const text = textCapture.text;
      const data = source.thumbnail.toPNG().toString('base64');
      const hash = createHash('sha256')
        .update(source.name)
        .update(text)
        .update(data)
        .update(JSON.stringify([!!tree, textCapture.limitReached, browserOrigin, canonicalPath]))
        .digest('hex');
      if (hash === this.lastHash) {
        this.state = 'capturing';
        return;
      }
      if (this.blocked || this.surface !== surfaceId) return;
      if (nativeContext && readWindowContext && JSON.stringify(await readWindowContext(surfaceId)) !== JSON.stringify(nativeContext)) {
        this.state = 'paused';
        return;
      }
      if (process.platform === 'darwin' && nativeContext && browserOrigin && (await historyMacBrowserOrigin(nativeContext)) !== browserOrigin) {
        this.state = 'paused';
        return;
      }
      if (process.platform === 'darwin' && nativeContext && canonicalPath && (await historyMacDocumentPath(surfaceId, nativeContext)) !== canonicalPath) {
        this.state = 'paused';
        return;
      }
      if (obsolete()) return;
      const now = new Date();
      const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const event: CapturedHistory = {
        deviceId: config.deviceId,
        policyVersion: config.version,
        sequence: this.sequence++,
        sessionId: this.sessionId,
        observedAt: now.toISOString(),
        localDate,
        appId: nativeContext?.appId ?? (surfaceId.startsWith('screen:') ? 'selected-screen' : source.name),
        title: source.name,
        ...(browserOrigin ? { url: browserOrigin } : {}),
        ...(canonicalPath ? { canonicalPath } : {}),
        text,
        accessibilityAvailable: !!tree,
        accessibilityTextLimitReached: textCapture.limitReached,
        screenshot: { mimeType: 'image/png', data },
      };
      await this.spool.stage(config.principalId, event, config.policy.maxBytes);
      if (obsolete()) return;
      if (!this.segment.append(event, performance.now(), config.policy.segmentSeconds)) {
        if (!(await this.flushSegment()) || !this.segment.append(event, performance.now(), config.policy.segmentSeconds)) {
          this.recoveredAuthority = null;
          this.state = 'error';
          return;
        }
      }
      this.lastHash = hash;
      this.state = 'capturing';
    } catch {
      this.recoveredAuthority = null;
      if (generation === this.captureGeneration) this.state = this.blocked || !this.surface ? 'paused' : 'error';
    } finally {
      try {
        if (admitted && !this.disposed) {
          await this.reportStatus(admitted);
          this.statusDeliveryError = false;
        }
      } catch {
        this.statusDeliveryError = true;
      } finally {
        this.busy = false;
      }
    }
  }
}
