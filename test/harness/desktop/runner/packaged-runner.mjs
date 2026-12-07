import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { lstat, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { captureScenarioError } from './error-diagnostic.mjs';
import { verifyImmutableReference } from './immutable-reference.mjs';
import { verifyBootstrapLocalServices } from './local-endpoints.mjs';
import { createOwnedWindowController } from './owned-window-controller.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class HarnessPreflightError extends Error {
  constructor(message) {
    super(message);
    this.name = 'HarnessPreflightError';
  }
}

/** At most one abandoned connector per failed launch; errors remain scalar and observable. */
export function createAttachmentDisposalTracker() {
  const records = [];
  let overflow = false;
  return {
    track(pending, dispose) {
      if (records.length >= 9) {
        overflow = true;
        return;
      }
      const record = { state: 'pending-connector' };
      records.push(record);
      record.settled = Promise.resolve(pending).then(
        async (value) => {
          record.state = 'closing';
          try {
            await dispose(value);
            record.state = 'closed';
          } catch {
            record.state = 'failed';
            record.error = 'LATE_CDP_CLOSE_FAILED';
          }
        },
        () => {
          record.state = 'connector-rejected';
        },
      );
    },
    async settle(timeoutMs = 3000) {
      let timer;
      try {
        await Promise.race([
          Promise.all(records.map((record) => record.settled)),
          new Promise((resolve) => {
            timer = setTimeout(resolve, timeoutMs);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      const snapshot = {
        tracked: records.length,
        closed: records.filter((r) => r.state === 'closed').length,
        connectorRejected: records.filter((r) => r.state === 'connector-rejected').length,
        failed: records.filter((r) => r.state === 'failed').length,
        pending: records.filter((r) => r.state === 'pending-connector' || r.state === 'closing').length,
        overflow,
        records: records.map((r) => ({ state: r.state, ...(r.error ? { error: r.error } : {}) })),
      };
      return { ...snapshot, status: !snapshot.failed && !snapshot.pending && !overflow ? 'settled' : 'unverified-or-failed' };
    },
  };
}

/** Observe the exact launched child while an attachment operation is pending. */
export async function awaitOwnedLaunchOperation({ child, signal, operation, timeoutMs, onLateResult, disposalTracker = createAttachmentDisposalTracker() }) {
  let interval,
    timer,
    succeeded = false,
    pendingRejected = false,
    abortListener;
  const exited = () => child.exitCode != null || child.signalCode != null;
  const exitError = () => new Error(`Packaged app exited during attachment (code=${child.exitCode}, signal=${child.signalCode})`);
  const pending = Promise.resolve().then(operation);
  pending.then(
    () => {},
    () => {
      pendingRejected = true;
    },
  );
  try {
    const value = await Promise.race([
      pending,
      new Promise((_, reject) => {
        abortListener = () => reject(signal.reason ?? Error('PACKAGED_ATTACH_ABORTED'));
        if (signal.aborted) {
          abortListener();
          return;
        }
        signal.addEventListener('abort', abortListener, { once: true });
        if (exited()) {
          reject(exitError());
          return;
        }
        interval = setInterval(() => {
          if (exited()) reject(exitError());
        }, 20);
        timer = setTimeout(() => reject(new HarnessPreflightError('PACKAGED_ATTACH_OPERATION_DEADLINE')), timeoutMs);
      }),
    ]);
    succeeded = true;
    return value;
  } finally {
    if (!succeeded && !pendingRejected && onLateResult) disposalTracker.track(pending, onLateResult);
    clearInterval(interval);
    clearTimeout(timer);
    if (abortListener) signal.removeEventListener('abort', abortListener);
  }
}

/** Explicit local-functional mode only: outer Seatbelt remains inherited and enforced. */
export function appLaunchArguments({ outerSeatbeltOnly = false, platform = process.platform, isolation, runId }) {
  if (!outerSeatbeltOnly) {
    if (platform === 'darwin' && isolation?.enforcement === 'macOS sandbox-exec inherited process policy')
      throw new HarnessPreflightError(
        'Normal Chromium sandbox is incompatible with inherited macOS Seatbelt (forbidden-sandbox-reinit); choose explicit outerSeatbeltOnly for local functional diagnosis or a compatible isolated runner',
      );
    return [];
  }
  if (
    platform !== 'darwin' ||
    isolation?.enforcement !== 'macOS sandbox-exec inherited process policy' ||
    isolation?.runId !== runId ||
    isolation?.loopback !== true ||
    isolation?.externalDenied !== true ||
    isolation?.outsideWriteDenied !== true ||
    isolation?.envReadDenied !== true
  )
    throw new HarnessPreflightError('outerSeatbeltOnly requires this run’s verified macOS outer OS policy; no fallback or unsandboxed execution');
  return ['--no-sandbox'];
}

/** A stuck CDP transport must never prevent the owned-process cleanup attempt. */
export async function closePackagedResources({ browser, supervisor, report, browserCloseTimeoutMs = 3000, windowController }) {
  let timer;
  try {
    if (windowController) {
      try {
        await windowController.close();
      } catch (error) {
        report.windowControllerCleanupError = error.message;
        report.status = 'failed';
      }
    }
    if (browser) {
      await Promise.race([
        Promise.resolve().then(() => browser.close()),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Browser close deadline exceeded (${browserCloseTimeoutMs}ms)`)), browserCloseTimeoutMs);
        }),
      ]);
    }
  } catch (error) {
    report.browserCleanupError = error.message;
    report.status = 'failed';
  } finally {
    clearTimeout(timer);
    try {
      report.cleanup = (await supervisor.close()) ?? { status: 'exit-confirmed', evidence: 'process-ledger.json' };
    } catch (error) {
      report.cleanup = { status: 'failed', reason: error.message };
      report.status = 'failed';
    }
  }
}

export function assertLoopbackOrigin(value) {
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new HarnessPreflightError(`Expected a credential-free loopback origin: ${url.origin}`);
  return url.origin;
}

export async function hashFile(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function createBuildReceipt({ appPath, sourceBeforeBuild, workspaceRoot = process.cwd(), platform = process.platform }) {
  const current = await sourceFingerprint(workspaceRoot);
  if (!sourceBeforeBuild || current !== sourceBeforeBuild) throw new HarnessPreflightError('Source changed during build; no valid receipt can be recorded');
  const files = packagedPaths(appPath, platform);
  return {
    schemaVersion: 1,
    sourceFingerprint: current,
    appSha256: await hashFile(files.asar),
    serverSha256: await hashFile(files.server),
    recordedAtUtc: new Date().toISOString(),
    platform,
    arch: process.arch,
  };
}

/** Includes dirty/untracked source bytes. No Git network operation or build mutation. */
export async function sourceFingerprint(root = process.cwd()) {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'src', 'package.json', 'bun.lock'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean)
    .sort();
  const hash = createHash('sha256');
  for (const file of [...new Set(files)]) {
    hash.update(file).update('\0');
    try {
      hash.update(await readFile(path.join(root, file)));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      hash.update('<deleted>');
    }
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function packagedPaths(appPath, platform = process.platform) {
  const root = path.resolve(appPath);
  if (platform === 'darwin')
    return {
      executable: path.join(root, 'Contents/MacOS/Lilka'),
      asar: path.join(root, 'Contents/Resources/app.asar'),
      server: path.join(root, 'Contents/Resources/runtime/server/main.js'),
    };
  return {
    executable: platform === 'win32' ? path.join(root, 'Lilka.exe') : path.join(root, 'lilka'),
    asar: path.join(root, 'resources/app.asar'),
    server: path.join(root, 'resources/runtime/server/main.js'),
  };
}

/** A build receipt must be captured around a successful build, not inferred from mtime. */
export async function verifyBuild({ appPath, buildProof, workspaceRoot = process.cwd(), platform = process.platform, immutableReference }) {
  if (immutableReference !== undefined) {
    if (platform !== 'darwin') throw new HarnessPreflightError('Immutable original reference currently supports macOS only');
    const verified = await verifyImmutableReference({ ...immutableReference, appPath, workspaceRoot });
    if (buildProof && JSON.stringify(buildProof) !== JSON.stringify(verified.receipt))
      throw new HarnessPreflightError('Immutable reference requires its exact original receipt');
    return { ...packagedPaths(verified.appRoot, platform), ...verified.receipt, immutableReference: verified, sourceRoot: verified.sourceRoot };
  }
  const files = packagedPaths(appPath, platform);
  for (const file of Object.values(files)) if (!existsSync(file)) throw new HarnessPreflightError(`Packaged artifact missing: ${file}`);
  const relativeArtifact = path.relative(await realpath(workspaceRoot), await realpath(appPath));
  if (relativeArtifact.startsWith(`..${path.sep}`) || relativeArtifact === '..' || path.isAbsolute(relativeArtifact))
    throw new HarnessPreflightError('Only this workspace’s packaged artifact is accepted; installed/external applications are forbidden');
  if (!buildProof?.sourceFingerprint || !buildProof?.appSha256 || !buildProof?.serverSha256)
    throw new HarnessPreflightError('Missing build receipt: rebuild current checkout and record source/app/server hashes before baseline');
  const actual = {
    sourceFingerprint: await sourceFingerprint(workspaceRoot),
    appSha256: await hashFile(files.asar),
    serverSha256: await hashFile(files.server),
  };
  for (const key of Object.keys(actual)) if (actual[key] !== buildProof[key]) throw new HarnessPreflightError(`Stale or mismatched packaged build: ${key}`);
  return { ...files, ...actual };
}

export function secondsFromPs(value) {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(value.trim());
  if (!match) throw new Error(`Unsupported ps CPU time: ${value}`);
  return Number(match[1] ?? 0) * 86400 + Number(match[2] ?? 0) * 3600 + Number(match[3]) * 60 + Number(match[4]);
}

export function sampleProcesses(pids, { inspectorPath } = {}) {
  if (process.platform === 'win32') return { status: 'unsupported', reason: 'Windows CPU/private-commit sampler is not implemented' };
  if (!pids.length) return { status: 'missing', reason: 'No owned live PIDs supplied' };
  try {
    if (process.platform === 'darwin' && inspectorPath) {
      const output = execFileSync(inspectorPath, ['--resources', ...pids.map(String)], {
        encoding: 'utf8',
        timeout: 2000,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const rows = output
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      const processes = rows.filter((row) => row.status === 'available').map((row) => ({ ...row, cpuSeconds: (row.cpuUserNs + row.cpuSystemNs) / 1e9 }));
      if (
        rows.length !== pids.length ||
        rows.some((row, index) => row.pid !== pids[index]) ||
        processes.some((row) => ![row.cpuSeconds, row.rssBytes, row.physicalFootprintBytes].every((value) => Number.isFinite(value) && value >= 0))
      )
        throw new Error('Native resource sampler returned invalid or mismatched rows');
      return {
        status: processes.length ? 'available' : 'missing',
        processes,
        sharedRssCaveat: true,
        physicalFootprint: {
          status: processes.length === pids.length ? 'available' : 'partial',
          unit: 'bytes',
          source: 'macOS proc_pid_rusage RUSAGE_INFO_V4',
          caveat: 'Per-process OS footprint; sums do not prove exclusive physical allocation',
        },
        processErrors: rows.filter((row) => row.status !== 'available'),
      };
    }
    const output = execFileSync('ps', ['-o', 'pid=,time=,rss=', '-p', pids.join(',')], {
      encoding: 'utf8',
      timeout: 2_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const processes = output
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [pid, cpu, rss] = line.trim().split(/\s+/);
        return { pid: Number(pid), cpuSeconds: secondsFromPs(cpu), rssBytes: Number(rss) * 1024 };
      });
    return {
      status: processes.length ? 'available' : 'missing',
      processes,
      sharedRssCaveat: true,
      physicalFootprint: { status: 'unsupported', reason: 'OS physical-footprint sampler not implemented in this slice' },
    };
  } catch (error) {
    return { status: 'error', reason: error.message };
  }
}

/** Rolling diagnostic samples never stop resource-budget enforcement in long runs. */
export function recordProcessSample(report, sample, limit = 1200) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid process sample ring limit');
  const lifetime = (report.processSampling ??= { total: 0, missingOrError: 0, dropped: 0, peakSummedRssBytes: 0, peakSummedFootprintBytes: null });
  lifetime.total++;
  if (sample.status !== 'available') lifetime.missingOrError++;
  else {
    lifetime.peakSummedRssBytes = Math.max(
      lifetime.peakSummedRssBytes,
      sample.processes.reduce((sum, item) => sum + item.rssBytes, 0),
    );
    if (sample.physicalFootprint?.status === 'available')
      lifetime.peakSummedFootprintBytes = Math.max(
        lifetime.peakSummedFootprintBytes ?? 0,
        sample.processes.reduce((sum, item) => sum + item.physicalFootprintBytes, 0),
      );
  }
  if (report.samples.length >= limit) {
    report.samples.shift();
    lifetime.dropped++;
  }
  report.samples.push(sample);
}

export function summarizeProcessSamples(samples) {
  const available = samples.filter((sample) => sample.status === 'available');
  if (!available.length) return { status: 'missing', reason: 'No valid process resource samples; never treated as zero' };
  const maxCpu = new Map();
  let observedPeakSummedRssBytes = 0;
  let observedPeakSummedFootprintBytes = null;
  for (const sample of available) {
    observedPeakSummedRssBytes = Math.max(
      observedPeakSummedRssBytes,
      sample.processes.reduce((sum, item) => sum + item.rssBytes, 0),
    );
    if (sample.physicalFootprint?.status === 'available')
      observedPeakSummedFootprintBytes = Math.max(
        observedPeakSummedFootprintBytes ?? 0,
        sample.processes.reduce((sum, item) => sum + item.physicalFootprintBytes, 0),
      );
    for (const item of sample.processes) {
      const identity = `${item.pid}:${item.startTime ?? 'unknown'}`;
      maxCpu.set(identity, Math.max(maxCpu.get(identity) ?? 0, item.cpuSeconds));
    }
  }
  return {
    status: 'available',
    observedCpuSecondsLowerBound: [...maxCpu.values()].reduce((sum, value) => sum + value, 0),
    observedPeakSummedRssBytes,
    observedPeakSummedFootprintBytes,
    sampleCount: available.length,
    missingOrErrorSamples: samples.length - available.length,
    caveat: 'Polling can miss short-lived processes and between-sample peaks; summed RSS is not exclusive physical memory',
  };
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

/** Bootstrap paired differences; samples are runs, not correlated events from one run. */
export function evaluatePairedMetric({ baseline, candidate, relativeTolerance, absoluteTolerance, iterations = 2000 }) {
  if (
    !Array.isArray(baseline) ||
    !Array.isArray(candidate) ||
    baseline.length < 10 ||
    baseline.length !== candidate.length ||
    [...baseline, ...candidate].some((value) => !Number.isFinite(value) || value < 0)
  )
    return { status: 'inconclusive', reason: 'At least ten finite nonnegative paired run samples are required' };
  if (
    !Number.isFinite(relativeTolerance) ||
    !Number.isFinite(absoluteTolerance) ||
    relativeTolerance < 0 ||
    absoluteTolerance < 0 ||
    !Number.isInteger(iterations) ||
    iterations < 1000 ||
    iterations > 10000
  )
    return { status: 'inconclusive', reason: 'Frozen relative/absolute tolerances and bounded resampling policy required' };
  const differences = candidate.map((value, index) => value - baseline[index]);
  let seed = 0x12345678;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const resampled = Array.from({ length: iterations }, () =>
    median(Array.from({ length: differences.length }, () => differences[Math.floor(random() * differences.length)])),
  ).sort((a, b) => a - b);
  const interval95 = [resampled[Math.floor(iterations * 0.025)], resampled[Math.floor(iterations * 0.975)]];
  const allowedIncrease = Math.max(median(baseline) * relativeTolerance, absoluteTolerance);
  return {
    status: interval95[1] <= allowedIncrease ? 'passed' : interval95[0] > allowedIncrease ? 'failed' : 'inconclusive',
    baselineMedian: median(baseline),
    candidateMedian: median(candidate),
    medianPairedDifference: median(differences),
    interval95,
    allowedIncrease,
    pairedRuns: baseline.length,
    method: 'seeded-percentile-bootstrap-median-paired-differences',
    assumptions: 'Independent comparable run pairs; no p95/p99 inference from these samples',
  };
}

export function evaluatePerformanceGate({ baseline, candidate, compatible, requiredMetrics = [], budgets = {} }) {
  if (!compatible || !baseline || !candidate) return { status: 'inconclusive', reason: 'Missing or incompatible repeated baseline/candidate' };
  if (!requiredMetrics.length) return { status: 'inconclusive', reason: 'Nonempty required metric profile is mandatory' };
  const metrics = Object.fromEntries(
    requiredMetrics.map((key) => [key, evaluatePairedMetric({ baseline: baseline.metrics?.[key], candidate: candidate.metrics?.[key], ...budgets[key] })]),
  );
  return {
    status: Object.values(metrics).some((metric) => metric.status === 'failed')
      ? 'failed'
      : Object.values(metrics).some((metric) => metric.status === 'inconclusive')
        ? 'inconclusive'
        : 'passed',
    metrics,
  };
}

async function cdpPort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port; // Electron reserves on launch; collision fails bounded setup, never attaches to arbitrary existing CDP.
}

function ownedPids(snapshot) {
  const entries = Array.isArray(snapshot) ? snapshot : (snapshot?.processes ?? snapshot?.resources ?? []);
  return [...new Set(entries.map((item) => (typeof item === 'number' ? item : item.pid)).filter((pid) => Number.isInteger(pid) && pid > 0))];
}

/** Caller owns fixtures and environment; supervisor exclusively owns app/process cleanup. */
export async function runPackagedScenario(options) {
  const {
    environment,
    supervisor,
    scenario,
    platformOrigin,
    buildProof,
    appPath,
    immutableReference,
    workspaceRoot = process.cwd(),
    timeoutMs = 120_000,
    maxRssMiB = 4096,
    maxProcesses = 32,
    connectBrowser,
    outerSeatbeltOnly = false,
    nativeWindowControl = false,
    coldStartupFixture,
    loopbackAllocator,
    signal: externalSignal,
  } = options;
  if (typeof nativeWindowControl !== 'boolean') throw new HarnessPreflightError('nativeWindowControl must be explicit boolean');
  if (![timeoutMs, maxRssMiB, maxProcesses].every((value) => Number.isFinite(value) && value > 0))
    throw new HarnessPreflightError('Finite positive safety budgets are required');
  if (!environment?.root || !supervisor?.spawn || !supervisor?.close || !supervisor?.proveIsolation || typeof scenario !== 'function')
    throw new HarnessPreflightError('Environment, isolation supervisor and scenario are required');
  const artifacts = environment.paths?.artifacts ?? path.join(environment.root, 'artifacts');
  await mkdir(artifacts, { recursive: true });
  const started = performance.now();
  const report = {
    schemaVersion: 1,
    runId: environment.runId,
    status: 'setup-failed',
    clockDomain: 'orchestrator-performance-now',
    startedAtUtc: new Date().toISOString(),
    phases: [],
    restartPhases: [],
    backendIncarnations: [],
    samples: [],
    quality: null,
    performance: { status: 'inconclusive', reason: 'Single quality run; no statistical baseline' },
    capabilities: { physicalFootprint: 'unsupported', nativePermissions: 'not-tested', platformCoverage: process.platform },
  };
  const attachmentDisposals = createAttachmentDisposalTracker();
  let browser;
  let windowController;
  let page;
  let child;
  let sampleTimer;
  let sampling = false;
  let deadline;
  const abort = new AbortController();
  const externalAbort = () => {
    const reason = externalSignal.reason ?? new Error('Harness externally cancelled');
    report.status = 'cancelled';
    report.error = { name: reason?.name ?? 'Error', message: reason?.message ?? String(reason) };
    abort.abort(reason);
  };
  externalSignal?.addEventListener('abort', externalAbort, { once: true });
  if (externalSignal?.aborted) externalAbort();
  const mark = (phase) => report.phases.push({ phase, elapsedMs: performance.now() - started, clockDomain: report.clockDomain });
  const sample = async () => {
    if (sampling) return;
    sampling = true;
    try {
      const pids = ownedPids(await supervisor.snapshot());
      const observation = sampleProcesses(pids, { inspectorPath: environment.env?.LILKA_HARNESS_PROCESS_INSPECTOR_PATH });
      if (observation.physicalFootprint) report.capabilities.physicalFootprint = observation.physicalFootprint.status;
      recordProcessSample(report, { elapsedMs: performance.now() - started, ...observation });
      if (pids.length > maxProcesses) abort.abort(new Error(`Owned process safety budget exceeded: ${pids.length} > ${maxProcesses}`));
      if (observation.status === 'available' && observation.processes.reduce((sum, item) => sum + item.rssBytes, 0) > maxRssMiB * 1024 * 1024)
        abort.abort(new Error(`Summed RSS safety budget exceeded: ${maxRssMiB} MiB; not exclusive physical RAM`));
    } catch (error) {
      recordProcessSample(report, { elapsedMs: performance.now() - started, status: 'error', reason: error.message });
    } finally {
      sampling = false;
    }
  };
  try {
    abort.signal.throwIfAborted();
    report.build = await verifyBuild({ appPath, buildProof, workspaceRoot, immutableReference });
    report.build.executableSha256 = await hashFile(report.build.executable);
    const origin = assertLoopbackOrigin(platformOrigin);
    report.isolation = await supervisor.proveIsolation();
    if (
      report.isolation?.loopback !== true ||
      report.isolation?.externalDenied !== true ||
      report.isolation?.outsideWriteDenied !== true ||
      report.isolation?.envReadDenied !== true ||
      !report.isolation?.enforcement
    )
      throw new HarnessPreflightError('OS isolation proof unavailable; packaged execution refused');
    if (coldStartupFixture !== undefined) {
      if (immutableReference || coldStartupFixture?.kind !== 'sc01-populated-cold-v1' || typeof coldStartupFixture.prepare !== 'function')
        throw new HarnessPreflightError('Only the explicit current-build SC01 cold dataset capability is supported');
      if (existsSync(environment.env?.LILKA_DATABASE_PATH ?? path.join(environment.paths?.data ?? environment.root, 'lilka.db')))
        throw new HarnessPreflightError('Cold startup preparation requires an absent private database');
      const descriptor = await coldStartupFixture.prepare({ environment, build: report.build });
      abort.signal.throwIfAborted();
      const { validateColdStartupDescriptor } = await import('./cold-startup-preflight.mjs');
      report.coldStartupFixture = await validateColdStartupDescriptor({ descriptor, environment, build: report.build });
    } else if (existsSync(environment.env?.LILKA_DATABASE_PATH ?? path.join(environment.paths?.data ?? environment.root, 'lilka.db')))
      throw new HarnessPreflightError('Fresh-data safety profile only: preseeded databases need an explicit reviewed endpoint manifest');
    report.localServicePolicy = await verifyBootstrapLocalServices({
      workspaceRoot: report.build.sourceRoot ?? workspaceRoot,
      isolation: report.isolation,
    });
    if (report.isolation?.loopbackAllowlist?.enforced === true)
      report.localServicePolicy = {
        ...report.localServicePolicy,
        limitation:
          'Strict opt-in exact TCP loopback port allowlist inherited by owned processes; runtime denial probes execute in the declared probe runtime, not individually in every engine.',
        strictLoopbackManifestSha256: report.isolation.loopbackAllowlist.manifestSha256,
      };
    const appArguments = appLaunchArguments({ outerSeatbeltOnly, isolation: report.isolation, runId: environment.runId });
    report.capabilities.chromiumInnerSandbox = outerSeatbeltOnly ? false : 'product-default-not-independently-observed';
    report.capabilities.outerSeatbeltOnly = outerSeatbeltOnly;
    report.capabilities.productionFlagsEquivalent = !outerSeatbeltOnly;
    if (outerSeatbeltOnly)
      report.performance = {
        status: 'inconclusive',
        reason:
          'Local functional test only: Chromium inner sandbox disabled under verified inherited outer Seatbelt; not production-equivalent rendering/security/performance',
      };
    mark('preflight-complete');
    const fixedEnvironment = JSON.stringify(environment.env);
    const fixedRoot = environment.root;
    const fixedData = environment.paths.data;
    const fixedDataReal = fixedData ? await realpath(fixedData) : undefined;
    const usedCdpPorts = new Set();
    const localConnect =
      connectBrowser ??
      (async (endpoint) => {
        const { chromium } = await import('@playwright/test');
        return chromium.connectOverCDP(endpoint, { timeout: 2000 });
      });
    let appReady = false;
    let launchAttempts = 0;
    let everReady = false,
      interruptedLaunch = false,
      failedLaunchRecoveryUsed = false;
    let restarting;
    let activeBuild = { appPath, buildProof, immutableReference };
    const restartMark = (phase, extra = {}) => {
      const event = { phase, elapsedMs: performance.now() - started, clockDomain: report.clockDomain, ...extra };
      report.restartPhases.push(event);
      mark(`restart:${phase}`);
    };
    const launchAndAttach = async () => {
      if (launchAttempts >= 9) throw new HarnessPreflightError('Eight internal restarts per private run is the bounded safety limit');
      report.launchAttempts = ++launchAttempts;
      abort.signal.throwIfAborted();
      let port;
      for (let attempt = 0; attempt < 10; attempt++) {
        port = loopbackAllocator ? (await loopbackAllocator.take('cdp')).port : await cdpPort();
        if (!usedCdpPorts.has(port)) break;
        port = undefined;
      }
      if (!port) throw new HarnessPreflightError('Could not reserve a new CDP port for this incarnation');
      usedCdpPorts.add(port);
      abort.signal.throwIfAborted();
      const inspectorPort = nativeWindowControl ? (loopbackAllocator ? (await loopbackAllocator.take('inspector')).port : await cdpPort()) : undefined;
      child = await supervisor.spawn(report.build.executable, inspectorPort ? [...appArguments, `--inspect=127.0.0.1:${inspectorPort}`] : appArguments, {
        role: 'electron-main',
        cwd: environment.root,
        env: { ...environment.env, LILKA_PLATFORM_API_URL: origin, LILKA_PERFORMANCE_SMOKE_CDP_PORT: String(port), LILKA_COMPACT_LOGS: 'true' },
      });
      const tails = { stdout: '', stderr: '' };
      for (const stream of ['stdout', 'stderr'])
        child[stream]?.on('data', (chunk) => {
          tails[stream] = (tails[stream] + chunk.toString()).slice(-65536);
        });
      report.appOutputTails = tails;
      await sample();
      mark('app-spawned');
      while (!browser) {
        abort.signal.throwIfAborted();
        if (child.exitCode != null || child.signalCode != null)
          throw new Error(`Packaged app exited before CDP (code=${child.exitCode}, signal=${child.signalCode})`);
        try {
          const launchedChild = child;
          browser = await awaitOwnedLaunchOperation({
            child: launchedChild,
            signal: abort.signal,
            timeoutMs: 2500,
            operation: () => localConnect(`http://127.0.0.1:${port}`),
            onLateResult: (late) => late.close(),
            disposalTracker: attachmentDisposals,
          });
        } catch (error) {
          abort.signal.throwIfAborted();
          if (child.exitCode != null || child.signalCode != null)
            throw new Error(`Packaged app exited before CDP (code=${child.exitCode}, signal=${child.signalCode})`);
          if (error instanceof HarnessPreflightError) throw error;
          await sleep(200);
        }
      }
      while (!page) {
        abort.signal.throwIfAborted();
        if (child.exitCode != null || child.signalCode != null)
          throw new Error(`Packaged app exited before page (code=${child.exitCode}, signal=${child.signalCode})`);
        page = browser.contexts()[0]?.pages()[0];
        if (!page) await sleep(100);
      }
      await awaitOwnedLaunchOperation({
        child,
        signal: abort.signal,
        timeoutMs,
        operation: () =>
          page.waitForFunction(() => Boolean(window.electronAPI?.isElectron && window.electronAPI?.localServerUrl), null, { timeout: timeoutMs }),
      });
      const endpoint = await page.evaluate(() => window.electronAPI.localServerUrl);
      assertLoopbackOrigin(endpoint);
      const ownedEndpoint = JSON.parse(await readFile(path.join(environment.paths.data, 'runtime-endpoint.json'), 'utf8'));
      const identities = await supervisor.snapshot();
      if (endpoint !== `http://127.0.0.1:${ownedEndpoint.port}` || !ownedPids(identities).includes(ownedEndpoint.pid))
        throw new HarnessPreflightError('CDP page/backend does not match this run endpoint and owned process tree');
      report.backendOwnership = ownedEndpoint;
      mark('ui-backend-endpoint-ready');
      if (nativeWindowControl) {
        windowController = await createOwnedWindowController({
          port: inspectorPort,
          pid: child.pid,
          executable: report.build.executable,
          supervisor,
          rendererUrl: page.url(),
          signal: abort.signal,
        });
        mark('native-window-controller-ready');
        report.capabilities.nativeWindowControl = {
          enabled: true,
          scope: 'owned-electron-main-node-inspector',
          diagnosticFlag: true,
          productionFlagsEquivalent: false,
        };
      }
      const health = await fetch(`${endpoint}/health`, { signal: abort.signal }).then((response) => response.json());
      if (health.product !== 'lilka' || health.runtime !== 'desktop' || health.database !== 'ready') throw new Error('Real desktop backend is not fully ready');
      report.health = health;
      const incarnation = {
        index: report.backendIncarnations.length,
        endpoint,
        ...ownedEndpoint,
        electronPid: child.pid,
        cdpPort: port,
        readyElapsedMs: performance.now() - started,
        clockDomain: report.clockDomain,
        processIdentity: (Array.isArray(identities) ? identities : (identities?.processes ?? [])).find((row) => row.pid === ownedEndpoint.pid),
        appOutputTails: tails,
      };
      report.backendIncarnations.push(incarnation);
      const { createTRPCClient, httpLink } = await import('@trpc/client');
      const client = createTRPCClient({
        links: [httpLink({ url: `${endpoint}/trpc`, fetch: (url, init) => fetch(url, { ...init, signal: abort.signal }) })],
      });
      appReady = true;
      everReady = true;
      interruptedLaunch = false;
      return { page, client, endpoint, windowController };
    };
    const restartApp = (restartOptions = {}) => {
      const { prepareStoppedDatabase, fixtureId, upgradeBuild, termination, recoverFailedLaunch } = restartOptions;
      if (recoverFailedLaunch !== undefined && recoverFailedLaunch !== true)
        return Promise.reject(new HarnessPreflightError('Recovery mode must be explicit true'));
      if (recoverFailedLaunch && (appReady || !everReady || !interruptedLaunch || failedLaunchRecoveryUsed || upgradeBuild))
        return Promise.reject(new HarnessPreflightError('No owned interrupted launch is recoverable'));
      if (termination !== undefined && termination !== 'kill-owned') return Promise.reject(new HarnessPreflightError('Unknown owned termination mode'));
      if (
        upgradeBuild &&
        (!activeBuild.immutableReference ||
          prepareStoppedDatabase ||
          !upgradeBuild.appPath ||
          !upgradeBuild.buildProof ||
          Object.keys(upgradeBuild).some((key) => !['appPath', 'buildProof'].includes(key)))
      )
        return Promise.reject(
          new HarnessPreflightError('Upgrade requires original immutable boot then explicit current-checkout receipt; no database transformation'),
        );
      if (
        Object.keys(restartOptions).some(
          (key) => !['prepareStoppedDatabase', 'fixtureId', 'upgradeBuild', 'termination', 'recoverFailedLaunch'].includes(key),
        ) ||
        (prepareStoppedDatabase !== undefined &&
          (typeof prepareStoppedDatabase !== 'function' || typeof fixtureId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(fixtureId))) ||
        (fixtureId !== undefined && prepareStoppedDatabase === undefined)
      )
        return Promise.reject(new HarnessPreflightError('Explicit stopped-database fixture requires a reviewed fixtureId and callback'));

      if (restarting)
        return prepareStoppedDatabase || upgradeBuild || termination || recoverFailedLaunch
          ? Promise.reject(new HarnessPreflightError('Cannot attach a database fixture to an in-flight restart'))
          : restarting;
      if (launchAttempts >= 9) return Promise.reject(new HarnessPreflightError('Eight internal restarts per private run is the bounded safety limit'));
      if ((!appReady && !recoverFailedLaunch) || abort.signal.aborted)
        return Promise.reject(new HarnessPreflightError('Restart requires this run’s first fully ready private app'));
      const previousChild = child;
      let launchAttempted = false;
      restarting = (async () => {
        appReady = false;
        interruptedLaunch = false;
        if (recoverFailedLaunch) failedLaunchRecoveryUsed = true;
        restartMark('requested', { incarnation: report.backendIncarnations.length - 1, termination: termination ?? 'graceful-owned' });
        if (!supervisor.stopOwned) throw new HarnessPreflightError('Supervisor does not implement restart-safe stopOwned');
        let browserTimer;
        try {
          await windowController?.close();
        } catch (error) {
          restartMark('window-controller-close-error', { error: error.message });
        } finally {
          windowController = undefined;
        }
        try {
          if (browser)
            await Promise.race([
              Promise.resolve().then(() => browser.close()),
              new Promise((_, reject) => {
                browserTimer = setTimeout(() => reject(new Error('Restart CDP close deadline exceeded')), options.browserCloseTimeoutMs ?? 3000);
              }),
            ]);
          restartMark('cdp-closed');
        } catch (error) {
          restartMark('cdp-close-error', { error: error.message });
        } finally {
          clearTimeout(browserTimer);
          browser = undefined;
          page = undefined;
        }
        const stopped = await supervisor.stopOwned(termination === 'kill-owned' ? { initialSignal: 'SIGKILL' } : undefined);
        if (stopped?.status !== 'exit-confirmed' || stopped.remaining !== 0 || ownedPids(await supervisor.snapshot()).length)
          throw new HarnessPreflightError('Restart refused: old owned process exit not confirmed');
        restartMark('owned-exit-confirmed', { cleanup: stopped });
        abort.signal.throwIfAborted();
        if (environment.root !== fixedRoot || environment.paths.data !== fixedData || JSON.stringify(environment.env) !== fixedEnvironment)
          throw new HarnessPreflightError('Restart environment changed from first private boot');
        const database = environment.env?.LILKA_DATABASE_PATH;
        const databaseStat = database ? await lstat(database) : undefined;
        if (!database || (await realpath(fixedData)) !== fixedDataReal || !databaseStat?.isFile() || databaseStat.isSymbolicLink())
          throw new HarnessPreflightError('Restart requires the original private regular SQLite file');
        const relativeDatabase = path.relative(fixedDataReal, await realpath(database));
        if (relativeDatabase === '..' || relativeDatabase.startsWith(`..${path.sep}`) || path.isAbsolute(relativeDatabase))
          throw new HarnessPreflightError('Restart database escaped the first private data directory');
        if (prepareStoppedDatabase) {
          const snapshotDatabaseFiles = async () => {
            const hashes = {};
            for (const [name, file] of [
              ['database', database],
              ['wal', `${database}-wal`],
            ]) {
              try {
                const stat = await lstat(file);
                if (!stat.isFile() || stat.isSymbolicLink()) throw new HarnessPreflightError('Database fixture file must be private and regular');
                hashes[name] = await hashFile(file);
              } catch (error) {
                if (error.code !== 'ENOENT') throw error;
                hashes[name] = null;
              }
            }
            return hashes;
          };
          const before = await snapshotDatabaseFiles();
          restartMark('database-fixture-started', { fixtureId, before });
          const result = await prepareStoppedDatabase(Object.freeze({ databasePath: database, dataRoot: fixedDataReal, signal: abort.signal }));
          abort.signal.throwIfAborted();
          if (
            environment.root !== fixedRoot ||
            environment.paths.data !== fixedData ||
            JSON.stringify(environment.env) !== fixedEnvironment ||
            (await realpath(fixedData)) !== fixedDataReal
          )
            throw new HarnessPreflightError('Database fixture changed the private environment');
          const afterStat = await lstat(database);
          const afterRelative = path.relative(fixedDataReal, await realpath(database));
          if (
            !afterStat.isFile() ||
            afterStat.isSymbolicLink() ||
            afterRelative === '..' ||
            afterRelative.startsWith(`..${path.sep}`) ||
            path.isAbsolute(afterRelative)
          )
            throw new HarnessPreflightError('Database fixture escaped the original private database');
          if (Buffer.byteLength(JSON.stringify(result) ?? '') > 65536) throw new HarnessPreflightError('Database fixture receipt exceeds64KiB');
          restartMark('database-fixture-prepared', { fixtureId, before, after: await snapshotDatabaseFiles(), result });
        }
        const previousVerified = await verifyBuild({ ...activeBuild, workspaceRoot });
        for (const key of ['executable', 'asar', 'server', 'sourceFingerprint', 'appSha256', 'serverSha256'])
          if (previousVerified[key] !== report.build[key]) throw new HarnessPreflightError(`Restart build changed: ${key}`);
        if ((await hashFile(previousVerified.executable)) !== report.build.executableSha256) throw new HarnessPreflightError('Restart executable changed');
        if (upgradeBuild) {
          const nextBuild = await verifyBuild({ ...upgradeBuild, workspaceRoot });
          await verifyBootstrapLocalServices({ workspaceRoot, isolation: report.isolation });
          nextBuild.executableSha256 = await hashFile(nextBuild.executable);
          report.buildHistory ??= [report.build];
          report.buildHistory.push(nextBuild);
          report.build = nextBuild;
          activeBuild = { ...upgradeBuild };
          restartMark('original-to-current-upgrade-verified', { sourceFingerprint: nextBuild.sourceFingerprint });
        }
        // The first boot alone admits fresh data. This closure can reuse only that same private database.
        await rm(path.join(environment.paths.data, 'runtime-endpoint.json'), { force: true });
        restartMark('same-build-verified');
        launchAttempted = true;
        const next = await launchAndAttach();
        restartMark('ready', { incarnation: report.backendIncarnations.length - 1, endpoint: next.endpoint });
        return next;
      })()
        .catch((error) => {
          interruptedLaunch =
            launchAttempted && child !== previousChild && everReady && !failedLaunchRecoveryUsed && !abort.signal.aborted && child?.signalCode === 'SIGKILL';
          restartMark('failed', {
            error: error.message,
            recoverableOwnedLaunch: interruptedLaunch,
            failedPid: child?.pid ?? null,
            observedSignal: child?.signalCode ?? null,
          });
          throw error;
        })
        .finally(() => {
          restarting = undefined;
        });
      return restarting;
    };
    sampleTimer = setInterval(() => {
      void sample();
    }, 1000);
    const work = async () => {
      const { client, endpoint } = await launchAndAttach();
      const quality = await scenario({
        page,
        client,
        endpoint,
        environment,
        mark,
        build: report.build,
        isolation: report.isolation,
        signal: abort.signal,
        restartApp,
        windowController,
        observeResources: async () =>
          sampleProcesses(ownedPids(await supervisor.snapshot()), { inspectorPath: environment.env?.LILKA_HARNESS_PROCESS_INSPECTOR_PATH }),
      });
      abort.signal.throwIfAborted();
      report.quality = quality;
      if (report.quality?.status !== 'passed') throw new Error('Scenario did not return explicit quality passed');
      mark('quality-complete');
      report.status = 'quality-passed-performance-inconclusive';
    };
    await Promise.race([
      work(),
      new Promise((_, reject) => {
        if (abort.signal.aborted) reject(abort.signal.reason);
        else abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true });
      }),
      new Promise((_, reject) => {
        deadline = setTimeout(() => {
          abort.abort(new Error('Packaged scenario deadline exceeded'));
          reject(abort.signal.reason);
        }, timeoutMs);
      }),
    ]);
  } catch (error) {
    report.status = externalSignal?.aborted
      ? 'cancelled'
      : !child || (error instanceof HarnessPreflightError && !report.backendIncarnations.length)
        ? 'setup-failed'
        : 'failed';
    report.error = { name: error.name, message: error.message };
    await captureScenarioError({ error, report, artifacts });
    if (page) {
      try {
        await page.screenshot({ path: path.join(artifacts, 'quality-failure.png'), timeout: 3000 });
      } catch (captureError) {
        report.failureScreenshotError = captureError.message;
      }
    }
  } finally {
    clearTimeout(deadline);
    clearInterval(sampleTimer);
    abort.abort(new Error('Harness teardown'));
    await closePackagedResources({ browser, supervisor, report, windowController });
    report.attachmentDisposals = await attachmentDisposals.settle(options.browserCloseTimeoutMs ?? 3000);
    if (report.attachmentDisposals.status !== 'settled') {
      report.status = 'failed';
      report.attachmentCleanupError = 'LATE_CDP_DISPOSAL_UNVERIFIED_OR_FAILED';
    }
    report.elapsedMs = performance.now() - started;
    report.processSummary = {
      ...summarizeProcessSamples(report.samples),
      lifetime: report.processSampling,
      retainedWindow: {
        capacity: 1200,
        count: report.samples.length,
        fromElapsedMs: report.samples[0]?.elapsedMs ?? null,
        cpuLowerBoundWindowOnly: true,
      },
    };
    try {
      if (externalSignal?.aborted) externalAbort();
      await writeFile(path.join(artifacts, 'packaged-report.json'), `${JSON.stringify(report, null, 2)}\n`);
    } finally {
      externalSignal?.removeEventListener('abort', externalAbort);
    }
  }
  return report;
}
