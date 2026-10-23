import { execFileSync } from 'node:child_process';
import { expect, test } from 'bun:test';
import { createHarnessEnvironment } from '../../runner/environment.mjs';
import { recordProcessSample, sampleProcesses, summarizeProcessSamples } from '../../runner/packaged-runner.mjs';

test('macOS native CPU/RSS/footprint sampler reports real owned process with units and does not turn missing/error into zero', async () => {
  if (process.platform !== 'darwin') throw new Error('MACOS_NATIVE_RESOURCE_LANE_REQUIRED');
  const environment = await createHarnessEnvironment();
  try {
    const identities = execFileSync(environment.env.LILKA_HARNESS_PROCESS_INSPECTOR_PATH, ['-axo', 'pid=,ppid=,pgid=,lstart=,stat='], {
      encoding: 'utf8',
    });
    expect(identities.split('\n').some((line) => line.startsWith(process.pid + ' '))).toBe(true);
    const observation = sampleProcesses([process.pid], { inspectorPath: environment.env.LILKA_HARNESS_PROCESS_INSPECTOR_PATH });
    expect(observation.status).toBe('available');
    expect(observation.physicalFootprint.status).toBe('available');
    expect(observation.physicalFootprint.unit).toBe('bytes');
    expect(observation.processes[0].pid).toBe(process.pid);
    expect(observation.processes[0].rssBytes).toBeGreaterThan(0);
    expect(observation.processes[0].physicalFootprintBytes).toBeGreaterThan(0);
    expect(observation.processes[0].cpuSeconds).toBeGreaterThan(0);
    const nativeBefore = observation.processes[0].cpuSeconds;
    const usageBefore = process.cpuUsage();
    const started = performance.now();
    let work = 0;
    while (performance.now() - started < 250) work = Math.sqrt(work + Math.random());
    const nativeAfter = sampleProcesses([process.pid], { inspectorPath: environment.env.LILKA_HARNESS_PROCESS_INSPECTOR_PATH }).processes[0]
      .cpuSeconds;
    const usage = process.cpuUsage(usageBefore);
    const expected = (usage.user + usage.system) / 1e6;
    expect(Math.abs(nativeAfter - nativeBefore - expected)).toBeLessThan(Math.max(0.025, expected * 0.2));
    expect(Number.isFinite(work)).toBe(true);
    expect(observation.processes[0].startTime).toMatch(/^\d{24}$/);
    expect(sampleProcesses([]).status).toBe('missing');
    expect(sampleProcesses([process.pid], { inspectorPath: '/private/nonexistent-fixture-sampler' }).status).toBe('error');
    expect(sampleProcesses([2147483646], { inspectorPath: environment.env.LILKA_HARNESS_PROCESS_INSPECTOR_PATH }).physicalFootprint.status).toBe(
      'partial',
    );
    const summary = summarizeProcessSamples([observation, { status: 'error', reason: 'fixture-failure' }]);
    expect(summary.missingOrErrorSamples).toBe(1);
    expect(summary.observedPeakSummedFootprintBytes).toBeGreaterThan(0);
    const noFootprint = summarizeProcessSamples([{ status: 'available', processes: [{ pid: 1, cpuSeconds: 0, rssBytes: 1 }] }]);
    expect(noFootprint.observedPeakSummedFootprintBytes).toBeNull();
    expect(summarizeProcessSamples([{ status: 'missing' }]).status).toBe('missing');
    const reusedPid = summarizeProcessSamples([
      { status: 'available', processes: [{ pid: 1, startTime: 'a', cpuSeconds: 3, rssBytes: 1 }] },
      { status: 'available', processes: [{ pid: 1, startTime: 'b', cpuSeconds: 2, rssBytes: 1 }] },
    ]);
    expect(reusedPid.observedCpuSecondsLowerBound).toBe(5);
  } finally {
    await environment.cleanup();
  }
});

test('long-run sample ring stays bounded while lifetime failures and resource peaks keep advancing', () => {
  const report: any = { samples: [] };
  recordProcessSample(report, { status: 'error', reason: 'initial sampler failure', elapsedMs: 0 }, 10);
  recordProcessSample(
    report,
    {
      status: 'available',
      elapsedMs: 1,
      processes: [{ pid: 1, cpuSeconds: 1, rssBytes: 9000, physicalFootprintBytes: 12000 }],
      physicalFootprint: { status: 'available' },
    },
    10,
  );
  for (let index = 2; index < 4000; index++)
    recordProcessSample(
      report,
      {
        status: 'available',
        elapsedMs: index,
        processes: [{ pid: 1, cpuSeconds: index, rssBytes: 100, physicalFootprintBytes: 120 }],
        physicalFootprint: { status: 'available' },
      },
      10,
    );
  expect(report.samples).toHaveLength(10);
  expect(report.samples.at(-1).elapsedMs).toBe(3999);
  expect(report.processSampling).toEqual({
    total: 4000,
    missingOrError: 1,
    dropped: 3990,
    peakSummedRssBytes: 9000,
    peakSummedFootprintBytes: 12000,
  });
  expect(() => recordProcessSample(report, { status: 'error' }, 0)).toThrow();
});
