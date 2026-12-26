import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { isFailStepKind, isFinalStepKind, isQualityGateStepKind, isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { DotAgentsCapabilityService } from '../../application/services/dotagents-capability.service';
import { buildDefaultDeliveryLineInput, DEFAULT_DELIVERY_LINE_NAME } from '../../application/services/dotagents-line-workflow.helper';

const DEFAULT_LINES_SEED_MARKER_FILENAME = '.default-lines-seed.json';
const DEFAULT_LINES_SEED_VERSION = 2;
const LEGACY_DELIVERY_STATION_NAMES = ['planner', 'executor', 'validator', 'qualityreviewer'] as const;

interface DefaultLinesSeedMarker {
  version: number;
  seeded: string[];
}

interface GlobalLineStepSummary {
  id: string;
  name?: string | null;
  stepKind?: string | null;
  agentId?: string | null;
  parentId?: string | null;
}

interface GlobalLineDetail {
  id: string;
  name?: string | null;
  steps?: GlobalLineStepSummary[];
}

interface GlobalLinesCapabilityApi {
  list: (projectId: string | null, scope?: string) => Promise<Array<{ id?: string; name?: string | null }>>;
  get?: (projectId: string | null, id: string) => Promise<GlobalLineDetail | null>;
  createWorkflow: (projectId: string | null, input: Record<string, unknown>, callerAgentId?: string | null) => Promise<unknown>;
}

interface GlobalStepsCapabilityApi {
  execute: (name: string, input: Record<string, unknown>, projectId: string | null) => Promise<unknown>;
}

interface GlobalAgentsCapabilityApi {
  update?: (projectId: string | null, input: Record<string, unknown>) => Promise<unknown>;
}

function normalizeLineName(value: string): string {
  return value.trim().toLowerCase();
}

function resolveMarkerPath(): string {
  return join(resolveDotAgentsUserRoot(), DEFAULT_LINES_SEED_MARKER_FILENAME);
}

async function readSeedMarker(markerPath: string): Promise<DefaultLinesSeedMarker> {
  try {
    const raw = await readFile(markerPath, 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown; seeded?: unknown } | null;
    const version = typeof parsed?.version === 'number' && Number.isInteger(parsed.version) ? parsed.version : 1;
    const seeded = Array.isArray(parsed?.seeded) ? parsed.seeded.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0) : [];
    return { version, seeded };
  } catch {
    return { version: 0, seeded: [] };
  }
}

async function writeSeedMarkerAtomically(markerPath: string, marker: DefaultLinesSeedMarker): Promise<void> {
  const dir = dirname(markerPath);
  const tempPath = join(dir, `.default-lines-seed.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(tempPath, `${JSON.stringify(marker, null, 2)}\n`, 'utf8');
    await rename(tempPath, markerPath);
  } catch {
    await rm(tempPath, { force: true }).catch(() => undefined);
  }
}

function hasSeededLine(marker: DefaultLinesSeedMarker, lineName: string): boolean {
  const target = normalizeLineName(lineName);
  return marker.seeded.some((entry) => normalizeLineName(entry) === target);
}

function buildNextMarker(marker: DefaultLinesSeedMarker, lineName: string): DefaultLinesSeedMarker {
  const seeded = hasSeededLine(marker, lineName) ? marker.seeded : [...marker.seeded, lineName];
  return { version: DEFAULT_LINES_SEED_VERSION, seeded };
}

interface LegacyDeliveryStations {
  planner: GlobalLineStepSummary;
  executor: GlobalLineStepSummary;
  validator: GlobalLineStepSummary;
  reviewer: GlobalLineStepSummary;
}

function indexWorkStepsByName(steps: readonly GlobalLineStepSummary[]): Map<string, GlobalLineStepSummary> {
  const workSteps = steps.filter((step) => !step.parentId && !isTerminalStepKind(step.stepKind));
  const byName = new Map<string, GlobalLineStepSummary>();
  for (const step of workSteps) {
    const key = normalizeLineName(step.name ?? '');
    if (key) byName.set(key, step);
  }
  return byName;
}

function extractLegacyDeliveryStations(steps: readonly GlobalLineStepSummary[]): LegacyDeliveryStations | null {
  const byName = indexWorkStepsByName(steps);
  if (byName.size !== LEGACY_DELIVERY_STATION_NAMES.length) return null;
  const resolved = LEGACY_DELIVERY_STATION_NAMES.map((name) => byName.get(name));
  if (resolved.some((station) => !station)) return null;
  const [planner, executor, validator, reviewer] = resolved as GlobalLineStepSummary[];
  if (!isQualityGateStepKind(reviewer.stepKind)) return null;
  return { planner, executor, validator, reviewer };
}

function filterStepIds(ids: ReadonlyArray<string | null | undefined>): string[] {
  return ids.filter((id): id is string => Boolean(id));
}

function buildStationConvergencePayloads(
  stations: LegacyDeliveryStations,
  completedId: string | null,
  failedId: string | null,
): Array<Record<string, unknown>> {
  const { planner, executor, validator, reviewer } = stations;
  return [
    { id: planner.id, allowedNextStationIds: filterStepIds([executor.id, failedId]) },
    { id: executor.id, allowedNextStationIds: filterStepIds([validator.id, failedId]) },
    { id: validator.id, allowedNextStationIds: filterStepIds([reviewer.id, executor.id, failedId]) },
    {
      id: reviewer.id,
      stationKind: 'normal',
      description:
        'Independent read-only adversarial quality and compliance reviewer that routes via send_task to Completed (with walkthrough), Executor (rework), or Failed.',
      returnStationId: null,
      allowedNextStationIds: filterStepIds([executor.id, completedId, failedId]),
      maxRetries: 3,
      stationConfig: { preCheck: { mode: 'auto' } },
    },
  ];
}

async function convergeLegacyDeliveryAgents(stations: LegacyDeliveryStations, agentsApi: GlobalAgentsCapabilityApi | undefined): Promise<void> {
  if (typeof agentsApi?.update !== 'function') return;
  const defaultInput = buildDefaultDeliveryLineInput({ modelAgnostic: true });
  const specs = Array.isArray(defaultInput.agents) ? (defaultInput.agents as Array<Record<string, unknown>>) : [];
  const specsByName = new Map(specs.map((spec) => [normalizeLineName(String(spec.name ?? '')), spec]));

  const stationEntries: Array<[string, GlobalLineStepSummary]> = [
    ['planner', stations.planner],
    ['executor', stations.executor],
    ['validator', stations.validator],
    ['qualityreviewer', stations.reviewer],
  ];
  for (const [stationKey, station] of stationEntries) {
    if (!station.agentId) continue;
    const spec = specsByName.get(stationKey);
    if (!spec) continue;
    await agentsApi.update(null, {
      id: station.agentId,
      description: spec.description,
      systemPrompt: spec.systemPrompt,
      toolIds: spec.toolIds,
      toolUseMode: spec.toolUseMode ?? 'tool_names',
    });
  }
}

function buildOptionalCapability<T>(capabilities: DotAgentsCapabilityService, capabilityName: string): T | undefined {
  try {
    const built = capabilities.build([capabilityName]) as Record<string, unknown> | undefined;
    return built?.[capabilityName] as T | undefined;
  } catch {
    return undefined;
  }
}

function findTerminalStepIds(steps: readonly GlobalLineStepSummary[]): { completedId: string | null; failedId: string | null } {
  return {
    completedId: steps.find((step) => isFinalStepKind(step.stepKind))?.id ?? null,
    failedId: steps.find((step) => isFailStepKind(step.stepKind))?.id ?? null,
  };
}

async function applyStationConvergence(
  stations: LegacyDeliveryStations,
  allSteps: readonly GlobalLineStepSummary[],
  capabilities: DotAgentsCapabilityService,
): Promise<void> {
  const stepsApi = buildOptionalCapability<GlobalStepsCapabilityApi>(capabilities, 'steps');
  if (typeof stepsApi?.execute !== 'function') return;
  const { completedId, failedId } = findTerminalStepIds(allSteps);
  for (const payload of buildStationConvergencePayloads(stations, completedId, failedId)) {
    await stepsApi.execute('update_station', payload, null);
  }
  await convergeLegacyDeliveryAgents(stations, buildOptionalCapability<GlobalAgentsCapabilityApi>(capabilities, 'agents'));
}

async function convergeLegacyDeliveryLineIfNeeded(
  lineId: string | undefined,
  agencies: GlobalLinesCapabilityApi,
  capabilities: DotAgentsCapabilityService,
): Promise<void> {
  if (!lineId || typeof agencies.get !== 'function') return;
  const detail = await agencies.get(null, lineId);
  const allSteps = detail?.steps ?? [];
  const stations = extractLegacyDeliveryStations(allSteps);
  if (!stations) return;
  await applyStationConvergence(stations, allSteps, capabilities);
}

/**
 * Idempotently pre-seeds the global default delivery Line (`~/.agents/lines/delivery-and-verify`)
 * once per DotAgents user home, guarding re-seeding with `.default-lines-seed.json` so user
 * customizations or intentional deletions are permanently respected while legacy seeded v1
 * `delivery-and-verify` Lines converge cleanly to the curated v2 layout.
 */
@Injectable()
export class DefaultLinesSeed {
  constructor(
    private readonly capabilities: DotAgentsCapabilityService,
    @Optional() @InjectPinoLogger(DefaultLinesSeed.name) private readonly logger?: PinoLogger,
  ) {}

  async runBootstrap(): Promise<void> {
    const markerPath = resolveMarkerPath();
    const marker = await readSeedMarker(markerPath);
    if (marker.version >= DEFAULT_LINES_SEED_VERSION && hasSeededLine(marker, DEFAULT_DELIVERY_LINE_NAME)) return;

    try {
      const api = this.capabilities.build(['agencies']) as { agencies?: GlobalLinesCapabilityApi };
      const agencies = api.agencies;
      if (!agencies) return;

      const existingGlobalLines = await agencies.list(null, 'global');
      const existing = existingGlobalLines.find(
        (line) => typeof line.name === 'string' && normalizeLineName(line.name) === normalizeLineName(DEFAULT_DELIVERY_LINE_NAME),
      );
      if (!existing) {
        if (!hasSeededLine(marker, DEFAULT_DELIVERY_LINE_NAME)) {
          await agencies.createWorkflow(null, buildDefaultDeliveryLineInput({ modelAgnostic: true }), null);
        }
      } else {
        await convergeLegacyDeliveryLineIfNeeded(existing.id, agencies, this.capabilities);
      }

      await writeSeedMarkerAtomically(markerPath, buildNextMarker(marker, DEFAULT_DELIVERY_LINE_NAME));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger?.warn(`Failed to seed default global Line "${DEFAULT_DELIVERY_LINE_NAME}": ${message}`);
    }
  }
}
