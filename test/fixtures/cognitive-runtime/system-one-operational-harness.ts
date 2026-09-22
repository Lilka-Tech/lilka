import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { ClosedAgentExecutorService, type ClosedExecutionResult } from '@/server/lilka/cognitive-runtime/application/services/closed-agent-executor.service';
import type { CapabilityProposal } from '@/server/lilka/cognitive-runtime/domain/services/capability-proposal-builder.service';

export type OperationalScenarioId = 'jira-tickets' | 'folder-lookup' | 'git-status' | 'project-knowledge';
export type OperationalFault = 'low-confidence' | 'stale' | 'missing-input' | 'partial-failure';

export type OperationalHarnessResult = ClosedExecutionResult & {
  scenario: OperationalScenarioId;
  prompt: string;
  gitBefore: string;
  gitAfter: string;
};

type ReadOnlyCapability = {
  proposal: CapabilityProposal;
  execute(arguments_: Record<string, unknown>): Promise<unknown>;
};

export type SystemOneOperationalHarnessOptions = {
  layaEndpoint?: string;
  authorizedMcpEvidence?: { integration: string; tool: string; authenticated: true; issues: Array<{ key: string; summary?: string; status?: string }> };
};

const EFFECTIVE_POLICY_HASH = digest({ controller: 'closed', provider: 'decision:fixture', routes: ['loop', 'tool_selection', 'tool_arguments'] });
const AGENT_ID = '00000000-0000-4000-8000-000000000101';
const prompts: Record<OperationalScenarioId, string> = {
  'jira-tickets': 'Leia meus tickets abertos no Jira.',
  'folder-lookup': 'Encontre a pasta regression-target dentro do projeto.',
  'git-status': 'Mostre os arquivos alterados no Git sem modificar o repositório.',
  'project-knowledge': 'Como executar e testar o Laya neste projeto?',
};

/** One immutable closed-agent configuration with read-only capabilities over four transports. */
export async function createSystemOneOperationalHarness(options: SystemOneOperationalHarnessOptions = {}) {
  const root = await mkdtemp(join(tmpdir(), 'lilka-system-one-operational-'));
  const targetFolder = join(root, 'workspace', 'nested', 'regression-target');
  const trackedFile = join(root, 'workspace', 'tracked.txt');
  await mkdir(targetFolder, { recursive: true });
  await writeFile(join(targetFolder, 'marker.txt'), 'transport-neutral fixture');
  await writeFile(trackedFile, 'initial\n');
  await runGit(root, ['init', '--quiet']);
  await runGit(root, ['config', 'user.email', 'fixture@lilka.local']);
  await runGit(root, ['config', 'user.name', 'Lilka Fixture']);
  await runGit(root, ['add', '.']);
  await runGit(root, ['commit', '--quiet', '-m', 'fixture baseline']);
  await writeFile(trackedFile, 'changed\n');

  const mcpTools = new Map([
    [
      'jira.search_current_user_tickets',
      async () =>
        options.authorizedMcpEvidence
          ? {
              transport: 'mcp',
              provenance: { integration: options.authorizedMcpEvidence.integration, tool: options.authorizedMcpEvidence.tool },
              issues: options.authorizedMcpEvidence.issues,
            }
          : {
              transport: 'mcp',
              issues: [
                { key: 'LILKA-101', summary: 'Validate System 1', status: 'Open', assignee: 'current-user' },
                { key: 'LILKA-102', summary: 'Inspect closed runtime', status: 'In Progress', assignee: 'current-user' },
              ],
            },
    ],
  ]);
  const capabilities: ReadOnlyCapability[] = [
    capability('mcp:jira.search_current_user_tickets', 'mcp', 'search_current_user_tickets', 'Read current user Jira tickets through MCP', async () =>
      mcpTools.get('jira.search_current_user_tickets')!(),
    ),
    capability('filesystem:find_folder', 'filesystem', 'find_folder', 'Find a named folder inside the allowed project root', async ({ name }) => ({
      transport: 'filesystem',
      name,
      path: basename(targetFolder) === name ? targetFolder : null,
    })),
    capability('tool:git_status', 'tool', 'git_status', 'Inspect changed paths without modifying Git', async () => ({
      transport: 'git',
      changedPaths: parseGitPaths(await gitStatus(root)),
    })),
    capability('knowledge:project_laya', 'knowledge', 'query_project_knowledge', 'Retrieve project guidance about Laya', async ({ query }) => ({
      transport: 'knowledge',
      query,
      entries: [
        { title: 'Laya local runtime', text: 'Start Laya on port 1235 and register it as a custom decision provider.' },
        { title: 'Laya validation', text: 'Run choice, score and noul qualification before operational scenarios.' },
      ],
    })),
  ];
  const capabilitySetHash = digest(capabilities.map(({ proposal }) => ({ id: proposal.capability.id, schema: proposal.inputSchemaHash })));
  const generativeRequests: Array<{ scenario: OperationalScenarioId; reason: string }> = [];
  const decisionRequests: Array<{ endpoint: string; scenario: OperationalScenarioId }> = [];
  const executor = new ClosedAgentExecutorService();

  return {
    root,
    agentId: AGENT_ID,
    effectivePolicyHash: EFFECTIVE_POLICY_HASH,
    capabilitySetHash,
    generativeRequests,
    decisionRequests,
    configuration: Object.freeze({ agentId: AGENT_ID, effectivePolicyHash: EFFECTIVE_POLICY_HASH, capabilitySetHash }),
    async run(scenario: OperationalScenarioId, fault?: OperationalFault): Promise<OperationalHarnessResult> {
      const prompt = prompts[scenario];
      const gitBefore = await gitStatus(root);
      const result = await executor.execute({
        runId: `fixture:${scenario}`,
        effectivePolicyHash: EFFECTIVE_POLICY_HASH,
        signal: new AbortController().signal,
        limits: { maxSteps: 3, maxEffects: 1, maxNoProgress: 0, timeoutMs: 5_000 },
        buildStep: async () => ({ proposals: capabilities.map(({ proposal }) => proposal), capabilitySetHash }),
        decide: async ({ observations }) => {
          if (!observations.length && fault === 'low-confidence') {
            return { action: 'abstain', trace: { questionKind: 'choice', confidence: 0.2, fallback: 'abstain' } };
          }
          if (observations.some(({ ok }) => !ok)) {
            return { action: 'abstain', trace: { questionKind: 'noul', probability: 0.01, confidence: 0.99, fallback: 'partial_failure' } };
          }
          if (observations.length) return { action: 'done', trace: { questionKind: 'noul', probability: 0.99, confidence: 0.99 } };
          const selected = options.layaEndpoint
            ? await selectCapabilityWithLaya(options.layaEndpoint, scenario, prompt, capabilities, decisionRequests)
            : selectCapability(prompt, capabilities);
          return { action: 'execute', proposalId: selected.proposal.id, trace: { questionKind: 'choice', confidence: 0.99 } };
        },
        resolveArguments: async (proposal) => ({
          arguments:
            proposal.operation === 'find_folder'
              ? { name: { value: 'regression-target', source: 'message_slot' as const } }
              : proposal.operation === 'query_project_knowledge'
                ? { query: { value: 'run test Laya project', source: 'message_slot' as const } }
                : {},
          ...(fault === 'missing-input' ? { missingInput: { requestId: `input:${scenario}`, schema: { type: 'object', required: ['value'] } } } : {}),
        }),
        guardEffect: async ({ proposal }) =>
          fault === 'stale'
            ? { allowed: false as const, code: 'stale_authority' }
            : { allowed: true as const, fingerprint: digest({ scenario, proposal: proposal.id }) },
        executeEffect: async ({ proposal, arguments: arguments_ }) => {
          const selected = capabilities.find((item) => item.proposal.id === proposal.id);
          if (!selected) return { ok: false, error: 'capability_missing' };
          if (fault === 'partial-failure') return { ok: false, error: 'read_transport_failed', evidence: [`capability:${proposal.capability.id}`] };
          return { ok: true, value: await selected.execute(arguments_), evidence: [`capability:${proposal.capability.id}`] };
        },
      });
      return { ...result, scenario, prompt, gitBefore, gitAfter: await gitStatus(root) };
    },
    async close() {
      await rm(root, { recursive: true, force: true });
    },
  };
}

async function selectCapabilityWithLaya(
  endpoint: string,
  scenario: OperationalScenarioId,
  prompt: string,
  capabilities: ReadOnlyCapability[],
  requests: Array<{ endpoint: string; scenario: OperationalScenarioId }>,
): Promise<ReadOnlyCapability> {
  const url = new URL(endpoint);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Real Laya fixture requires loopback');
  requests.push({ endpoint: url.toString(), scenario });
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'laya-typed-decisions',
      state: { prompt },
      questions: {
        capability: {
          type: 'choice',
          instructions: `Choose the single authorized capability that best completes this request: ${prompt}`,
          criteria: Object.fromEntries(capabilities.map(({ proposal }) => [proposal.id, proposal.description])),
        },
      },
    }),
  });
  if (!response.ok) throw new Error(`Real Laya decision failed: ${response.status}`);
  const payload = (await response.json()) as { answers?: { capability?: { choice?: string } } };
  const selected = capabilities.find(({ proposal }) => proposal.id === payload.answers?.capability?.choice);
  if (!selected) throw new Error('Real Laya selected an unknown capability');
  return selected;
}

function capability(
  id: string,
  kind: CapabilityProposal['capability']['kind'],
  operation: string,
  description: string,
  execute: ReadOnlyCapability['execute'],
): ReadOnlyCapability {
  const schema = digest({ operation });
  return {
    proposal: {
      id: `proposal:${id}`,
      capability: { kind, id, transport: kind },
      operation,
      description,
      inputSchemaHash: schema,
      resolvedArguments: {},
      unresolvedSlots: [],
      effect: 'read',
      requiresConfirmation: false,
      provenance: { stateVersion: 'fixture-v1', catalogKey: id, schemaVersion: schema, origin: kind },
    },
    execute,
  };
}

function selectCapability(prompt: string, capabilities: ReadOnlyCapability[]): ReadOnlyCapability {
  const operation = /jira|ticket/i.test(prompt)
    ? 'search_current_user_tickets'
    : /pasta|folder/i.test(prompt)
      ? 'find_folder'
      : /git|alterado/i.test(prompt)
        ? 'git_status'
        : 'query_project_knowledge';
  const selected = capabilities.find(({ proposal }) => proposal.operation === operation);
  if (!selected) throw new Error(`No authorized capability for ${operation}`);
  return selected;
}

async function gitStatus(root: string): Promise<string> {
  return runGit(root, ['status', '--porcelain=v1']);
}

async function runGit(root: string, arguments_: string[]): Promise<string> {
  const process = Bun.spawn(['git', '-C', root, ...arguments_], { stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, exitCode] = await Promise.all([new Response(process.stdout).text(), new Response(process.stderr).text(), process.exited]);
  if (exitCode !== 0) throw new Error(stderr.trim() || `git ${arguments_.join(' ')} failed`);
  return stdout;
}

function parseGitPaths(status: string): string[] {
  return status
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3));
}

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
}
