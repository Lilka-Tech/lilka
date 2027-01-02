import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QualityGateEvaluator } from '@/server/lilka/tasks/domain/services/quality-gate-evaluator.service';
import {
  appendEvidenceBlocks,
  collectWorkspaceEvidence,
  executeStationPreCheck,
  formatPreviousStationHandoff,
  HANDOFF_FIELD_MAX_BYTES,
  PRECHECK_OUTPUT_MAX_BYTES,
  WORKSPACE_ARTIFACT_PREVIEW_MAX_BYTES,
  WORKSPACE_DIFF_MAX_BYTES,
} from '@/server/lilka/tasks/domain/services/station-handoff-evidence.helper';
import { StepPreparationService } from '@/server/lilka/tasks/domain/services/step-preparation.service';
import { StepStateManager } from '@/server/lilka/tasks/domain/services/step-state-manager.service';
import { TaskCancellationHandler } from '@/server/lilka/tasks/domain/services/task-cancellation-handler.service';
import { TaskProgressPublisher } from '@/server/lilka/tasks/domain/services/task-progress-publisher.service';
import { TaskStepTraversalService } from '@/server/lilka/tasks/domain/services/task-step-traversal.service';
import type { ExecutableAgencyStep, ExecutionRuntime } from '@/server/lilka/tasks/domain/use-cases/types';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const tempDirs: string[] = [];

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe('station-handoff-evidence.helper', () => {
  it('replaces prior evidence envelopes idempotently when resuming a step instead of duplicating them', () => {
    const first = appendEvidenceBlocks('Original handoff', [
      '<workspace_evidence>\nOLD WORKSPACE\n</workspace_evidence>',
      '<station_precheck_evidence>\nOLD PRECHECK\n</station_precheck_evidence>',
    ]);
    const resumed = appendEvidenceBlocks(first, [
      '<workspace_evidence>\nFRESH WORKSPACE\n</workspace_evidence>',
      '<station_precheck_evidence>\nFRESH PRECHECK\n</station_precheck_evidence>',
    ]);
    expect(resumed).toContain('Original handoff');
    expect(resumed).toContain('FRESH WORKSPACE');
    expect(resumed).toContain('FRESH PRECHECK');
    expect(resumed).not.toContain('OLD WORKSPACE');
    expect(resumed).not.toContain('OLD PRECHECK');
    expect(resumed.match(/<workspace_evidence>/g)).toHaveLength(1);
    expect(resumed.match(/<station_precheck_evidence>/g)).toHaveLength(1);
  });

  it('formats <previous_station_handoff> with optional fields and caps each field at 6 KiB', () => {
    const hugeObservations = `${'HEAD-MARKER-'.repeat(400)}${'TAIL-MARKER-'.repeat(400)}`;
    const envelope = formatPreviousStationHandoff({
      fromStationName: 'Draft',
      instruction: 'Verify the draft against citations.',
      observations: hugeObservations,
      artifacts: ['docs/report.md', 'https://example.com/ref-1'],
      verification: 'All 4 links returned HTTP 200.',
    });

    expect(envelope).toContain('<previous_station_handoff>');
    expect(envelope).toContain('From: Draft');
    expect(envelope).toContain('Instruction:\nVerify the draft against citations.');
    expect(envelope).toContain('Observations:\nHEAD-MARKER-');
    expect(envelope).toContain('TAIL-MARKER-');
    expect(envelope).toContain('[truncated ');
    expect(envelope).toContain('Artifacts:\n- docs/report.md\n- https://example.com/ref-1');
    expect(envelope).toContain('Verification:\nAll 4 links returned HTTP 200.');
    expect(Buffer.byteLength(envelope, 'utf8')).toBeLessThan(HANDOFF_FIELD_MAX_BYTES * 2);

    const minimal = formatPreviousStationHandoff({
      fromStationName: 'Research',
      instruction: 'Synthesize findings.',
    });
    expect(minimal).not.toContain('Observations:');
    expect(minimal).not.toContain('Artifacts:');
    expect(minimal).not.toContain('Verification:');
  });

  it('returns null from collectWorkspaceEvidence outside Git repos and on clean Git repos', async () => {
    const nonGitDir = await createTempDir('lilka-non-git-');
    await writeFile(join(nonGitDir, 'notes.txt'), 'hello\n', 'utf8');
    expect(await collectWorkspaceEvidence(nonGitDir)).toBeNull();
    expect(await collectWorkspaceEvidence(undefined)).toBeNull();

    const gitDir = await createTempDir('lilka-clean-git-');
    await ExecHelper.execFile('git', ['init'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['config', 'user.name', 'Test User'], { cwd: gitDir });
    await writeFile(join(gitDir, 'file.txt'), 'v1\n', 'utf8');
    await ExecHelper.execFile('git', ['add', '.'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: gitDir });

    expect(await collectWorkspaceEvidence(gitDir)).toBeNull();
  });

  it('collects bounded <workspace_evidence> in a dirty Git repo and caps diff at 10 KiB', async () => {
    const gitDir = await createTempDir('lilka-dirty-git-');
    await ExecHelper.execFile('git', ['init'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['config', 'user.name', 'Test User'], { cwd: gitDir });
    await writeFile(join(gitDir, 'app.ts'), 'export const version = 1;\n', 'utf8');
    await ExecHelper.execFile('git', ['add', '.'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: gitDir });

    const bigPatchLines = Array.from({ length: 400 }, (_, i) => `export const line_${i} = "${'x'.repeat(50)}";`).join('\n');
    await writeFile(join(gitDir, 'app.ts'), `export const version = 2;\n${bigPatchLines}\nexport const tailSentinel = true;\n`, 'utf8');

    const evidence = await collectWorkspaceEvidence(gitDir);
    expect(evidence).not.toBeNull();
    expect(evidence!).toContain('<workspace_evidence>');
    expect(evidence!).toContain('Git status:');
    expect(evidence!).toContain('M app.ts');
    expect(evidence!).toContain('Diff stat:');
    expect(evidence!).toContain('Diff:');
    expect(evidence!).toContain('tailSentinel');
    expect(evidence!).toContain('[truncated ');
    expect(Buffer.byteLength(evidence!, 'utf8')).toBeLessThan(WORKSPACE_DIFF_MAX_BYTES + 4096);
  });

  it('lists and previews newly created untracked source files even without handoffArtifacts and bounds when > 20 untracked files exist', async () => {
    const gitDir = await createTempDir('lilka-untracked-git-');
    await ExecHelper.execFile('git', ['init'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['config', 'user.name', 'Test User'], { cwd: gitDir });
    await writeFile(join(gitDir, 'README.md'), '# Repo\n', 'utf8');
    await ExecHelper.execFile('git', ['add', '.'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: gitDir });

    await mkdir(join(gitDir, 'src'), { recursive: true });
    await writeFile(join(gitDir, 'src/migrations.ts'), 'export function upcastEvent(raw: unknown) {\n  return { version: 2, raw };\n}\n', 'utf8');

    const evidence = await collectWorkspaceEvidence(gitDir);
    expect(evidence).not.toBeNull();
    expect(evidence!).toContain('Untracked files:');
    expect(evidence!).toContain('- src/migrations.ts');
    expect(evidence!).toContain('Untracked file previews:');
    expect(evidence!).toContain('--- src/migrations.ts ---');
    expect(evidence!).toContain('export function upcastEvent');

    // When > 20 untracked files exist and handoffArtifacts is empty, list is capped and auto-preview is skipped
    for (let i = 0; i < 22; i += 1) {
      await writeFile(join(gitDir, `src/extra-${i}.ts`), `export const n${i} = ${i};\n`, 'utf8');
    }
    const manyUntracked = await collectWorkspaceEvidence(gitDir);
    expect(manyUntracked).not.toBeNull();
    expect(manyUntracked!).toContain('Untracked files:');
    expect(manyUntracked!).toContain('more untracked files)');
    expect(manyUntracked!).not.toContain('Untracked file previews:');
  });

  it('prioritizes handoffArtifacts (tracked diff + bounded untracked previews) before general repo diffs and skips secrets, binaries, and escapes', async () => {
    const outsideDir = await createTempDir('lilka-outside-');
    await writeFile(join(outsideDir, 'outside.txt'), 'OUTSIDE_ESCAPE_SECRET', 'utf8');

    const gitDir = await createTempDir('lilka-artifacts-git-');
    await ExecHelper.execFile('git', ['init'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['config', 'user.name', 'Test User'], { cwd: gitDir });
    await mkdir(join(gitDir, 'src'), { recursive: true });
    await writeFile(join(gitDir, 'src/legacy.ts'), 'export const legacy = 1;\n', 'utf8');
    await writeFile(join(gitDir, 'src/feature.ts'), 'export const feature = 1;\n', 'utf8');
    await ExecHelper.execFile('git', ['add', '.'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: gitDir });

    // Large unrelated diff in legacy.ts would normally crowd out feature.ts in a 10 KiB cap
    const hugeLegacy = Array.from({ length: 400 }, (_, i) => `export const legacy_${i} = "${'z'.repeat(60)}";`).join('\n');
    await writeFile(join(gitDir, 'src/legacy.ts'), `${hugeLegacy}\n`, 'utf8');
    await writeFile(join(gitDir, 'src/feature.ts'), 'export const feature = 2;\nexport const FEATURE_PRIORITY_MARKER = "ok";\n', 'utf8');
    await writeFile(join(gitDir, 'src/new-module.ts'), 'export const NEW_UNTRACKED_ARTIFACT_MARKER = 42;\n', 'utf8');
    await writeFile(join(gitDir, '.env'), 'API_KEY=DO_NOT_LEAK_ENV_SECRET\n', 'utf8');
    await writeFile(join(gitDir, 'secrets.env'), 'TOKEN=DO_NOT_LEAK_SECRETS_ENV\n', 'utf8');
    await writeFile(join(gitDir, 'cert.pem'), '-----BEGIN PRIVATE KEY-----\nDO_NOT_LEAK_PEM\n', 'utf8');
    await writeFile(join(gitDir, 'src/bin.dat'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]));
    await symlink(join(outsideDir, 'outside.txt'), join(gitDir, 'src/escape-link.txt'));

    const evidence = await collectWorkspaceEvidence(gitDir, undefined, {
      handoffArtifacts: [
        'src/feature.ts',
        'src/new-module.ts',
        '.env',
        'secrets.env',
        'cert.pem',
        'src/bin.dat',
        'src/escape-link.txt',
        '../outside.txt',
        'https://example.com/spec',
      ],
    });

    expect(evidence).not.toBeNull();
    const text = evidence!;
    const artifactDiffIdx = text.indexOf('Handoff artifact diff:');
    const artifactUntrackedIdx = text.indexOf('Handoff untracked files:');
    const generalDiffIdx = text.indexOf('\nDiff:\n');
    expect(artifactDiffIdx).toBeGreaterThan(-1);
    expect(artifactUntrackedIdx).toBeGreaterThan(artifactDiffIdx);
    expect(generalDiffIdx).toBeGreaterThan(artifactUntrackedIdx);
    expect(text).toContain('FEATURE_PRIORITY_MARKER');
    expect(text).toContain('NEW_UNTRACKED_ARTIFACT_MARKER');
    expect(text).not.toContain('DO_NOT_LEAK_ENV_SECRET');
    expect(text).not.toContain('DO_NOT_LEAK_SECRETS_ENV');
    expect(text).not.toContain('DO_NOT_LEAK_PEM');
    expect(text).not.toContain('OUTSIDE_ESCAPE_SECRET');
    expect(text).not.toContain('--- src/bin.dat ---');
    expect(text).not.toContain('--- src/escape-link.txt ---');
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThan(WORKSPACE_DIFF_MAX_BYTES + WORKSPACE_ARTIFACT_PREVIEW_MAX_BYTES + 8192);
  });

  it('passes outgoing station handoff artifacts from TaskStepTraversalService into downstream <workspace_evidence>', async () => {
    const gitDir = await createTempDir('lilka-traversal-artifacts-');
    await ExecHelper.execFile('git', ['init'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['config', 'user.name', 'Test User'], { cwd: gitDir });
    await writeFile(join(gitDir, 'README.md'), '# init\n', 'utf8');
    await ExecHelper.execFile('git', ['add', '.'], { cwd: gitDir });
    await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: gitDir });
    await mkdir(join(gitDir, 'src'), { recursive: true });
    await writeFile(join(gitDir, 'src/query.ts'), 'export const PARSED_BY_REVIEWER = true;\n', 'utf8');

    const capturedInputs: Array<{ stepId: string; input: string }> = [];
    const logger = createPinoLoggerMock() as any;
    const abortRegistry = { isTimedOut: () => false, refreshTimeout: () => {} };
    const publisher = new TaskProgressPublisher(
      { publishTask: () => {}, publish: () => {} } as any,
      {
        stepStarted: () => ({}),
        stepCompleted: () => ({}),
        stepFailed: () => ({}),
        qualityGateResult: () => ({}),
      } as any,
    );
    const service = new TaskStepTraversalService(
      {
        generateStepMessage: async (req: { stepId: string; input: string }) => {
          capturedInputs.push({ stepId: req.stepId, input: req.input });
          if (req.stepId === 'impl') {
            return {
              messageId: 'm1',
              output: 'Created src/query.ts',
              sendTasks: [{ instruction: 'Review src/query.ts', targetStepId: 'gate', artifacts: ['src/query.ts'] }],
              usage: { tokensIn: 1, tokensOut: 1, costUsd: 0 },
            };
          }
          return {
            messageId: 'm2',
            output: '{"status":"approved","feedback":"Looks good"}',
            usage: { tokensIn: 1, tokensOut: 1, costUsd: 0 },
          };
        },
      } as any,
      { queryAgencyById: async () => null } as any,
      new TaskCancellationHandler(logger, abortRegistry as any),
      publisher,
      new StepPreparationService(),
      new StepStateManager(publisher, abortRegistry as any),
      new QualityGateEvaluator(),
      {
        ensureTerminalSteps: async () => {},
        resolveFinalStepId: (steps: ExecutableAgencyStep[]) => steps.find((step) => step.stepKind === 'final')?.id ?? null,
        resolveFailStepId: (steps: ExecutableAgencyStep[]) => steps.find((step) => step.stepKind === 'fail')?.id ?? null,
      } as any,
      logger,
    );

    const steps: ExecutableAgencyStep[] = [
      { id: 'impl', name: 'Implementer', order: 0, agent: { id: 'a1', name: 'Impl' }, allowedNextStepIds: ['gate'] } as any,
      {
        id: 'gate',
        name: 'ReviewGate',
        order: 1,
        stepKind: 'quality_gate',
        agent: { id: 'a2', name: 'Rev' },
        returnStepId: 'impl',
        allowedNextStepIds: ['final'],
      } as any,
      { id: 'final', name: 'Completed', order: 2, stepKind: 'final', allowedNextStepIds: [] } as any,
    ];
    const runtime: ExecutionRuntime = {
      task: { id: 'task-1', type: 'agency', agencyId: 'line-1', status: 'running', input: 'Build query', context: { currentPath: gitDir } } as any,
      usage: { tokensIn: 0, tokensOut: 0, costUsd: null },
      abortSignal: new AbortController().signal,
      abortTask: () => {},
      completedStepIds: new Set(),
      stepExecutions: [],
      attemptsByStep: new Map(),
      persist: async () => null,
      agencyStack: ['line-1'],
      invocationPath: [],
      messageService: {} as any,
    };

    const outcome = await service.executeStepSequence(runtime, steps, 'Build query', { finalStepId: 'final', failStepId: null, initialStepId: 'impl' });
    expect(outcome.taskOutcome?.label).toBe('concluído');
    const gateCall = capturedInputs.find((entry) => entry.stepId === 'gate');
    expect(gateCall).toBeDefined();
    expect(gateCall!.input).toContain('<workspace_evidence>');
    expect(gateCall!.input).toContain('Handoff untracked files:');
    expect(gateCall!.input).toContain('--- src/query.ts ---');
    expect(gateCall!.input).toContain('PARSED_BY_REVIEWER');
  });

  it('executes preCheck.command with bounded 12 KiB head+tail output and enforces timeoutMs', async () => {
    const dir = await createTempDir('lilka-precheck-');

    const okEvidence = await executeStationPreCheck({
      preCheck: { command: 'printf "first-line\\n" && printf "x%.0s" $(seq 1 20000) && printf "\\nlast-sentinel\\n"' },
      workspaceRoot: dir,
    });
    expect(okEvidence).not.toBeNull();
    expect(okEvidence!).toContain('<station_precheck_evidence>');
    expect(okEvidence!).toContain('Exit code: 0');
    expect(okEvidence!).toContain('Timed out: false');
    expect(okEvidence!).toContain('first-line');
    expect(okEvidence!).toContain('last-sentinel');
    expect(okEvidence!).toContain('[truncated ');
    expect(Buffer.byteLength(okEvidence!, 'utf8')).toBeLessThan(PRECHECK_OUTPUT_MAX_BYTES + 1024);

    const timedOutEvidence = await executeStationPreCheck({
      preCheck: { command: 'sleep 5', timeoutMs: 1_000 },
      workspaceRoot: dir,
    });
    expect(timedOutEvidence).not.toBeNull();
    expect(timedOutEvidence!).toContain('Exit code: timeout');
    expect(timedOutEvidence!).toContain('Timed out: true');
  });

  it('executes preCheck.toolName via toolRunner when supplied', async () => {
    const evidence = await executeStationPreCheck({
      preCheck: { toolName: 'validate_schema', args: { target: 'spec.json' }, timeoutMs: 5_000 },
      toolRunner: async (name, args) => ({ checked: name, target: args.target, valid: true }),
    });

    expect(evidence).not.toBeNull();
    expect(evidence!).toContain('Tool: validate_schema');
    expect(evidence!).toContain('Status: ok');
    expect(evidence!).toContain('"valid": true');
  });
});
