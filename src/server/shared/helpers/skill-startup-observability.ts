import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { types } from 'node:util';
import type { DataSource } from 'typeorm';
import { SKILL_STARTUP_PHASES, type SkillStartupDiagnostics } from '../types/skill-startup-diagnostics';

type Phase = SkillStartupDiagnostics['phases'][number];
type Probe = { bootId: string; phases: Map<string, Phase> };
const probes = new WeakMap<DataSource, Probe>(),
  wrapped = new WeakSet<object>(),
  context = new AsyncLocalStorage<{
    probe: Probe;
    phase: Phase;
    active: boolean;
  }>();
const bump = (phase: Phase, key: Exclude<keyof Phase, 'phase' | 'countersSaturated'>, n = 1) => {
  const next = phase[key] + Math.max(0, n);
  if (next >= Number.MAX_SAFE_INTEGER) phase.countersSaturated = true;
  phase[key] = Math.min(Number.MAX_SAFE_INTEGER, next);
};
const phaseRow = (phase: Phase['phase']): Phase => ({
  phase,
  invocations: 0,
  active: 0,
  firstStartedAtMs: 0,
  lastEndedAtMs: 0,
  elapsedMs: 0,
  failed: 0,
  sqlStatements: 0,
  sqlInFlight: 0,
  sqlFailed: 0,
  sqlRows: 0,
  contentSelects: 0,
  metadataSelects: 0,
  contentBytes: 0,
  contentUnknownRows: 0,
  countersSaturated: false,
  fsContentReads: 0,
  fsContentReadBytes: 0,
  fsContentWrites: 0,
  fsContentWriteBytes: 0,
  fsCacheReads: 0,
  fsCacheWrites: 0,
  fsMetadataOperations: 0,
  fsInFlight: 0,
  fsFailed: 0,
  packagesSkipped: 0,
  packagesRebuilt: 0,
  packagesFailed: 0,
  instrumentationFailed: 0,
});
function own(object: object, key: PropertyKey): unknown {
  if (types.isProxy(object)) throw Error('DIAGNOSTIC_PROXY_RESULT');
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (descriptor && !('value' in descriptor)) throw Error('DIAGNOSTIC_ACCESSOR_RESULT');
  return descriptor?.value;
}
function observeRows(phase: Phase, result: unknown, content: boolean) {
  let rows: unknown = result;
  if (rows && typeof rows === 'object' && !Array.isArray(rows)) rows = own(rows, 'records') ?? own(rows, 'raw');
  if (!Array.isArray(rows)) return;
  if (types.isProxy(rows)) throw Error('DIAGNOSTIC_PROXY_ROWS');
  bump(phase, 'sqlRows', rows.length);
  if (!content) return;
  for (let i = 0; i < rows.length; i++) {
    const row = own(rows, String(i));
    if (!row || typeof row !== 'object') continue;
    // Content projection aliases emitted by SQLite/TypeORM; never enumerate or serialize rows.
    let found = false;
    for (const key of [
      'content',
      'promptTemplate',
      'f_content',
      'file_content',
      'skill_promptTemplate',
      'SkillFileEntity_content',
      'SkillEntity_promptTemplate',
    ]) {
      const value = own(row, key);
      if (typeof value === 'string') {
        found = true;
        bump(phase, 'contentBytes', Buffer.byteLength(value));
      }
    }
    if (!found) bump(phase, 'contentUnknownRows');
  }
}
/** Install once per actual runner. The observer returns the original query promise/result. */
export function installSkillStartupObservability(db: DataSource) {
  if (probes.has(db)) return;
  const probe: Probe = { bootId: randomUUID(), phases: new Map() };
  probes.set(db, probe);
  const create = db.createQueryRunner;
  db.createQueryRunner = function (...args: Parameters<DataSource['createQueryRunner']>) {
    const runner = create.apply(this, args);
    if (wrapped.has(runner)) return runner;
    wrapped.add(runner);
    const query = runner.query;
    runner.query = function (...queryArgs: Parameters<typeof query>) {
      const active = context.getStore();
      if (!active?.active || active.probe !== probe) return query.apply(this, queryArgs);
      const phase = active.phase;
      let content = false;
      try {
        const sql = queryArgs[0];
        bump(phase, 'sqlStatements');
        if (typeof sql !== 'string' || sql.length > 65536) throw Error('DIAGNOSTIC_SQL_UNCLASSIFIED');
        if (/^\s*(SELECT|WITH)\b/i.test(sql) && /\bskill(?:_file)?_entity\b/i.test(sql)) {
          content = /\b(content|promptTemplate)\b/i.test(sql) || /(?:\bSELECT|,)\s*(?:["`[\]\w]+\s*\.\s*)?\*/i.test(sql);
          bump(phase, content ? 'contentSelects' : 'metadataSelects');
        }
      } catch {
        bump(phase, 'instrumentationFailed');
      }
      bump(phase, 'sqlInFlight');
      let operation: ReturnType<typeof query>;
      try {
        operation = query.apply(this, queryArgs);
      } catch (error) {
        phase.sqlInFlight--;
        bump(phase, 'sqlFailed');
        throw error;
      }
      // Both handlers resolve; observer failure cannot replace the driver's original result/error.
      void operation.then(
        (result) => {
          try {
            observeRows(phase, result, content);
          } catch {
            bump(phase, 'instrumentationFailed');
          } finally {
            phase.sqlInFlight--;
          }
        },
        () => {
          phase.sqlInFlight--;
          bump(phase, 'sqlFailed');
        },
      );
      return operation;
    };
    return runner;
  };
}
export async function withSkillStartupPhase<T>(db: DataSource | undefined, name: Phase['phase'], operation: () => Promise<T>): Promise<T> {
  if (!(SKILL_STARTUP_PHASES as readonly string[]).includes(name)) throw Error('SKILL_STARTUP_PHASE_INVALID');
  if (!db) return operation();
  installSkillStartupObservability(db);
  const probe = probes.get(db)!;
  let phase = probe.phases.get(name);
  if (!phase) {
    phase = phaseRow(name);
    probe.phases.set(name, phase);
  }
  bump(phase, 'invocations');
  bump(phase, 'active');
  const started = performance.now();
  if (phase.invocations === 1) phase.firstStartedAtMs = started;
  const owner = { probe, phase, active: true };
  return context.run(owner, async () => {
    try {
      return await operation();
    } catch (error) {
      bump(phase!, 'failed');
      throw error;
    } finally {
      owner.active = false;
      phase!.active--;
      phase!.lastEndedAtMs = performance.now();
      bump(phase!, 'elapsedMs', phase!.lastEndedAtMs - started);
    }
  });
}
export function recordSkillPackageOutcome(outcome: 'skipped' | 'rebuilt' | 'failed') {
  const active = context.getStore();
  if (active?.active) bump(active.phase, outcome === 'skipped' ? 'packagesSkipped' : outcome === 'rebuilt' ? 'packagesRebuilt' : 'packagesFailed');
}
export async function observeSkillFilesystem<T>(
  kind: 'content-read' | 'content-write' | 'cache-read' | 'cache-write' | 'metadata',
  operation: () => Promise<T>,
  writeBytes: number | string = 0,
): Promise<T> {
  const active = context.getStore();
  if (!active?.active) return operation();
  const phase = active.phase;
  const key =
    kind === 'content-read'
      ? 'fsContentReads'
      : kind === 'content-write'
        ? 'fsContentWrites'
        : kind === 'cache-read'
          ? 'fsCacheReads'
          : kind === 'cache-write'
            ? 'fsCacheWrites'
            : 'fsMetadataOperations';
  bump(phase, key);
  bump(phase, 'fsInFlight');
  try {
    const result = await operation();
    if (kind === 'content-read' && typeof result === 'string') bump(phase, 'fsContentReadBytes', Buffer.byteLength(result));
    if (kind === 'content-write') bump(phase, 'fsContentWriteBytes', typeof writeBytes === 'string' ? Buffer.byteLength(writeBytes) : writeBytes);
    return result;
  } catch (error) {
    bump(phase, 'fsFailed');
    throw error;
  } finally {
    phase.fsInFlight--;
  }
}
export function skillStartupDiagnostics(db: DataSource): SkillStartupDiagnostics {
  const probe = probes.get(db);
  return {
    available: !!probe,
    bootId: probe?.bootId ?? null,
    clockDomain: 'process-performance-now',
    sqlClassification: 'conservative-skill-content-projection',
    sqlCoverage: 'typeorm-query-runner; native-connect-pragmas-excluded',
    contentByteCoverage: 'known-column-aliases-only',
    phases: probe
      ? SKILL_STARTUP_PHASES.flatMap((name) => {
          const phase = probe.phases.get(name);
          return phase ? [{ ...phase }] : [];
        })
      : [],
  };
}
