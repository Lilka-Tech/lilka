import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { compareAgencySteps } from '@/server/shared/constants/step-kind.constants';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { DotAgentsCapabilityService, type LineDetail } from '../../application/services/dotagents-capability.service';
import { buildDefaultDeliveryLineInput, DEFAULT_DELIVERY_LINE_NAME, serializeGlobalLine } from '../../application/services/dotagents-line-workflow.helper';

const DEFAULT_LINES_SEED_MARKER_FILENAME = '.default-lines-seed.json';
const DEFAULT_LINES_SEED_VERSION = 3;
// SHA-256 of JSON.stringify([description, systemPrompt]) shipped by v2. Never replace a user prompt based on the name alone.
const V2_AGENT_FINGERPRINTS = new Map([
  ['Planner', 'd0d220947c36b323887064dc1be674fc8d2140a0d68a95b2de858cd4752a1d82'],
  ['Validator', '07e0b1adbdfeb538ef6a523f5779cc7af617cf0ebe35d4a89f77286d490f4419'],
  ['QualityReviewer', 'bc0c33e6d60c210eb2cefd658f37b20780ddb19943cd5acc946acfcf6b05cddc'],
]);

type DefaultLine = ReturnType<typeof buildDefaultDeliveryLineInput>;
type DefaultStation = DefaultLine['stations'][number];
type DefaultAgent = DefaultLine['agents'][number];
type LineStep = NonNullable<LineDetail['steps']>[number];

interface DefaultLinesSeedMarker {
  version: number;
  seeded: string[];
}

interface GlobalLinesCapabilityApi {
  list: (projectId: string | null, scope?: string) => Promise<Array<{ id?: string; name?: string | null }>>;
  get: (projectId: string | null, id: string) => Promise<LineDetail | null>;
  createWorkflow: (projectId: string | null, input: Record<string, unknown>, callerAgentId?: string | null) => Promise<unknown>;
}

interface GlobalStepsCapabilityApi {
  execute: (name: string, input: Record<string, unknown>, projectId: string | null) => Promise<unknown>;
}

interface GlobalAgentDetail {
  name: string;
  scopeProjectId?: string | null;
  description: string;
  systemPrompt: string;
  toolUseMode: string;
  permissions?: Array<{ kind: string; toolId?: string | null }>;
}

interface GlobalAgentsCapabilityApi {
  list: (projectId: null) => Promise<Array<Pick<GlobalAgentDetail, 'name' | 'scopeProjectId'>>>;
  get: (projectId: null, id: string) => Promise<GlobalAgentDetail>;
  listTools: (input: { query: string; limit: number }, projectId: null) => Promise<{ tools: Array<{ id: string; name: string }> }>;
  update: (projectId: null, input: Record<string, unknown>) => Promise<unknown>;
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
    if (!Array.isArray(parsed?.seeded)) throw new Error('Invalid default Lines marker');
    const seeded = parsed.seeded.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0);
    return { version, seeded };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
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
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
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

function isStandaloneStation(step: LineStep): boolean {
  return !step.parentId && !step.subAgencyId && !step.parallelChildIds?.length && step.numberOfReexecutions == null && !step.curationStage;
}

function matchesStockRoutes(step: LineStep, spec: DefaultStation, byName: ReadonlyMap<string, LineStep>, v1: boolean): boolean {
  const gate = step.stepKind === 'quality_gate';
  const routes = v1 ? [gate ? 'completed' : spec.nextStations[0]] : spec.nextStations;
  const nextIds = routes.map((name) => byName.get(normalizeLineName(name))?.id);
  const returnId = gate ? byName.get('executor')?.id : null;
  return (step.returnStepId ?? null) === returnId && isDeepStrictEqual(step.allowedNextStepIds, nextIds);
}

function matchesStockPolicy(step: LineStep, spec: DefaultStation, v1: boolean): boolean {
  const reviewer = step.name === 'QualityReviewer';
  const gate = reviewer && v1;
  if (step.stepKind !== (gate ? 'quality_gate' : 'normal') || step.maxRetries !== 3) return false;
  const previousConfig = reviewer ? { preCheck: { mode: 'auto' }, ...(gate ? { onMaxRetriesExceeded: 'fail' } : {}) } : null;
  // A previous bootstrap may have stopped between station writes.
  return isDeepStrictEqual(step.stationConfig ?? null, previousConfig) || isDeepStrictEqual(step.stationConfig, targetConfig(spec, gate));
}

function targetConfig(spec: DefaultStation, gate: boolean) {
  return gate ? { ...spec.stationConfig, onMaxRetriesExceeded: 'fail' } : spec.stationConfig;
}

function matchesStockStation(step: LineStep, spec: DefaultStation, byName: ReadonlyMap<string, LineStep>, v1: boolean): boolean {
  if (step.name !== spec.name || !step.agentId || step.agentName !== spec.agentName) return false;
  if (!v1 && step.description !== spec.description) return false;
  return isStandaloneStation(step) && matchesStockPolicy(step, spec, v1) && matchesStockRoutes(step, spec, byName, v1);
}

function matchesStockLineSettings(line: LineDetail, defaults: DefaultLine): boolean {
  if (line.name !== defaults.name || line.description !== defaults.description || line.projectId || line.parentAgencyId) return false;
  return !line.continuousLoop && !line.conversationProcessing && line.outputPath === './output' && line.outputFormat === 'md';
}

function indexStockSteps(line: LineDetail): Map<string, LineStep> | undefined {
  if (line.steps?.length !== 6) return;
  const byName = new Map(line.steps.map((step) => [normalizeLineName(step.name), step]));
  if (byName.get('completed')?.stepKind !== 'final' || byName.get('failed')?.stepKind !== 'fail' || line.entryStepId !== byName.get('planner')?.id) return;
  return byName;
}

function matchStockStations(line: LineDetail, defaults: DefaultLine, v1: boolean): LineStep[] | undefined {
  if (!matchesStockLineSettings(line, defaults)) return;
  const byName = indexStockSteps(line);
  if (!byName) return;
  const stations: LineStep[] = [];
  for (const spec of defaults.stations) {
    const step = byName.get(normalizeLineName(spec.name));
    if (!step || !matchesStockStation(step, spec, byName, v1)) return;
    stations.push(step);
  }
  return stations;
}

async function readLineFile(): Promise<string | null> {
  const path = join(resolveDotAgentsUserRoot(), DOTAGENTS_LAYOUT.linesDir, DEFAULT_DELIVERY_LINE_NAME, 'line.md');
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function matchesProjection(line: LineDetail, source: string | null): boolean {
  if (!source || !line.steps) return false;
  // v1/v2 line.md omitted stationConfig. Never replace an edited or manually removed file.
  const steps = [...line.steps].sort(compareAgencySteps);
  const legacy = steps.map((step) => ({ ...step, stationConfig: null }));
  return source === serializeGlobalLine(line, legacy) || source === serializeGlobalLine(line, steps);
}

async function findStockAgent(api: GlobalAgentsCapabilityApi, stations: LineStep[], spec: DefaultAgent) {
  const expected = V2_AGENT_FINGERPRINTS.get(spec.name);
  const id = stations.find((step) => step.name === spec.name)?.agentId;
  if (!id || !expected) return;
  const agent = await api.get(null, id);
  if (agent.scopeProjectId || agent.name !== spec.name || agent.toolUseMode !== 'tool_names') return;
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([agent.description, agent.systemPrompt]))
    .digest('hex');
  if (fingerprint === expected) return { id, agent };
}

async function loadStockToolCatalog(api: GlobalAgentsCapabilityApi): Promise<Map<string, string>> {
  const catalog = new Map<string, string>();
  for (const query of ['file_', 'grep_search', 'git_', 'run_shell']) {
    const { tools } = await api.listTools({ query, limit: 100 }, null);
    for (const tool of tools) catalog.set(tool.id, tool.name);
  }
  return catalog;
}

function matchesStockGrants(agent: GlobalAgentDetail, spec: DefaultAgent, catalog: ReadonlyMap<string, string>): boolean {
  const grants = (agent.permissions ?? []).filter((grant) => grant.kind === 'tool').map((grant) => catalog.get(grant.toolId ?? ''));
  const oldTools = [...spec.toolIds, 'run_shell'];
  if (spec.name === 'Validator') oldTools.push('file_write', 'file_replace_text', 'file_edit_range', 'file_delete');
  return isDeepStrictEqual(grants.sort(), oldTools.sort());
}

async function updateStockAgents(api: GlobalAgentsCapabilityApi, stations: LineStep[], defaults: DefaultLine): Promise<void> {
  let catalog: Map<string, string> | undefined;
  for (const spec of defaults.agents) {
    const stock = await findStockAgent(api, stations, spec);
    if (!stock) continue;
    const patch: Record<string, unknown> = { id: stock.id, description: spec.description, systemPrompt: spec.systemPrompt };
    if (spec.name !== 'Planner') {
      if (!catalog?.size) catalog = await loadStockToolCatalog(api);
      if (!matchesStockGrants(stock.agent, spec, catalog)) continue;
      patch.toolIds = spec.toolIds;
    }
    await api.update(null, patch);
  }
}

/** Only the seed marker plus the original graph and projection identify a managed Line. */
@Injectable()
export class DefaultLinesSeed {
  constructor(
    private readonly capabilities: DotAgentsCapabilityService,
    @Optional() @InjectPinoLogger(DefaultLinesSeed.name) private readonly logger?: PinoLogger,
  ) {}

  async runBootstrap(): Promise<void> {
    try {
      const markerPath = resolveMarkerPath();
      const marker = await readSeedMarker(markerPath);
      const seeded = hasSeededLine(marker, DEFAULT_DELIVERY_LINE_NAME);
      if (marker.version >= DEFAULT_LINES_SEED_VERSION && seeded) return;
      const { agencies } = this.capabilities.build(['agencies']) as { agencies?: GlobalLinesCapabilityApi };
      if (!agencies) return;

      await this.seedOrUpgrade(agencies, seeded, marker.version);
      await writeSeedMarkerAtomically(markerPath, buildNextMarker(marker, DEFAULT_DELIVERY_LINE_NAME));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger?.warn(`Failed to seed default global Line "${DEFAULT_DELIVERY_LINE_NAME}": ${message}`);
    }
  }

  private async seedOrUpgrade(agencies: GlobalLinesCapabilityApi, seeded: boolean, version: number): Promise<void> {
    const lines = await agencies.list(null, 'global');
    const matches = lines.filter((line) => typeof line.name === 'string' && normalizeLineName(line.name) === normalizeLineName(DEFAULT_DELIVERY_LINE_NAME));
    const defaults = buildDefaultDeliveryLineInput({ modelAgnostic: true });
    if (!seeded) {
      if (!matches.length && (await readLineFile()) === null) await this.createDefaultLine(agencies, defaults);
      return;
    }
    if (matches.length !== 1 || !matches[0].id) return;
    const line = await agencies.get(null, matches[0].id);
    if (line) await this.upgrade(line, defaults, version === 1);
  }

  private async createDefaultLine(agencies: GlobalLinesCapabilityApi, defaults: DefaultLine): Promise<void> {
    const { agents } = this.capabilities.build(['agents']) as { agents?: GlobalAgentsCapabilityApi };
    // Reuse by station name without reconciling an existing agent's intentionally empty grants.
    const existing = (await agents?.list(null))?.filter((agent) => !agent.scopeProjectId) ?? [];
    const names = new Set(existing.map((agent) => normalizeLineName(agent.name)));
    const missing = defaults.agents.filter((spec) => !names.has(normalizeLineName(spec.name)));
    await agencies.createWorkflow(null, { ...defaults, agents: missing }, null);
  }

  private async upgrade(line: LineDetail, defaults: DefaultLine, v1: boolean): Promise<void> {
    const stations = matchStockStations(line, defaults, v1);
    if (!stations || !matchesProjection(line, await readLineFile())) return;
    const { steps, agents } = this.capabilities.build(['steps', 'agents']) as { steps: GlobalStepsCapabilityApi; agents?: GlobalAgentsCapabilityApi };
    for (const [index, step] of stations.entries()) {
      const stationConfig = targetConfig(defaults.stations[index], step.stepKind === 'quality_gate');
      if (!isDeepStrictEqual(step.stationConfig, stationConfig)) await steps.execute('update_station', { id: step.id, stationConfig }, null);
    }
    // v1's JSON gate must keep its own verdict prompt and return route.
    if (!v1 && agents?.get) await updateStockAgents(agents, stations, defaults);
  }
}
