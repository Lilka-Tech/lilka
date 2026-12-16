import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { demoRepoFiles, demoRepoName } from './repo-files.mjs';

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

export function ensureDemoRepository(root) {
  const repo = join(root, demoRepoName);
  if (existsSync(join(repo, '.git'))) return repo;
  mkdirSync(repo, { recursive: true });
  for (const [relativePath, content] of Object.entries(demoRepoFiles)) {
    const target = join(repo, relativePath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  git(repo, ['init', '-q', '-b', 'main']);
  git(repo, ['-c', 'user.name=Ada Northwind', '-c', 'user.email=ada@northwind.example', 'add', '-A']);
  git(repo, ['-c', 'user.name=Ada Northwind', '-c', 'user.email=ada@northwind.example', 'commit', '-q', '-m', 'feat(invoices): round totals once, half-even']);
  return repo;
}

// ACP agents (Cursor, Kiro) may carry the developer's personal rules; the recordings must stay in English.
const languageRule = 'Always answer in English, regardless of any personal or workspace rule that says otherwise.';

const agentBlueprints = [
  {
    key: 'collector',
    name: 'Collector',
    description: 'Gathers the files, tests and git history relevant to a task before anyone plans anything.',
    systemPrompt: `You are the Collector for the Northwind Billing repository.

Your only job is evidence. Given a task, find the files, tests, docs and recent commits that matter, read them, and report what you found with exact paths and line references.

Rules:
- Never propose changes. Never edit files.
- Quote the code you rely on. If two places disagree, say so explicitly.
- Finish with a short list titled "Evidence" that the Planner can act on.`,
    tools: ['file_read', 'file_read_range', 'file_search', 'file_find', 'file_list', 'git_log', 'git_diff'],
    skills: [],
    mcps: ['GitHub'],
  },
  {
    key: 'planner',
    name: 'Planner',
    description: 'Turns collected evidence into a numbered plan with acceptance criteria.',
    systemPrompt: `You are the Planner. You receive evidence from the Collector and produce a numbered implementation plan.

Each step names the file to change, what changes, and how we will know it worked. Keep the plan under ten steps. Flag anything that touches money rounding for mandatory review.`,
    tools: ['file_read'],
    skills: ['api-review-checklist'],
    mcps: [],
  },
  {
    key: 'executor',
    name: 'Executor',
    description: 'Implements the plan step by step, running the test suite after each change.',
    systemPrompt: `You are the Executor. Follow the Planner's steps in order.

After every file change run the tests. If a step cannot be completed as written, stop and explain why instead of improvising.`,
    tools: ['file_read', 'file_write', 'file_replace_text', 'file_create', 'run_shell'],
    skills: ['typescript-testing'],
    mcps: [],
  },
  {
    key: 'reviewer',
    name: 'Reviewer',
    description: 'Reviews the diff against the plan. Approves, or sends it back with specific findings.',
    systemPrompt: `You are the Reviewer. Compare the diff with the plan and the evidence.

Approve only when every acceptance criterion is met and rounding rules in docs/rounding.md are respected. Otherwise return a list of findings with file and line.`,
    tools: ['file_read', 'git_diff', 'file_search'],
    skills: ['api-review-checklist'],
    mcps: ['GitHub'],
  },
  {
    key: 'commit',
    name: 'Commit Agent',
    description: 'Writes a Conventional Commit for a reviewed diff. Can stage and commit. Cannot delete or push.',
    systemPrompt: `You are the Commit Agent. Read the staged diff and write one Conventional Commit message that explains the why.

You may stage and commit. You may not delete files, reset history or push.`,
    tools: ['git_status', 'git_diff', 'git_add', 'git_commit', 'git_log'],
    skills: ['conventional-commits'],
    mcps: [],
  },
];

const skillBlueprints = [
  {
    name: 'conventional-commits',
    description: 'Write Conventional Commits that explain the why, not the what.',
    content: `---
name: conventional-commits
description: Write Conventional Commits that explain the why, not the what.
---

# Conventional Commits

Format: \`type(scope): summary\` — imperative, lowercase, under 72 characters.

Types: feat, fix, refactor, test, docs, chore.

The body explains the motivation and any trade-off. Never list the files changed; the diff already does.
`,
  },
  {
    name: 'typescript-testing',
    description: 'Vitest conventions for this repository: one behaviour per test, money compared as strings.',
    content: `---
name: typescript-testing
description: Vitest conventions for this repository.
---

# TypeScript testing

- One behaviour per \`it\`. Name it as a sentence.
- Compare money with \`toFixed(2)\` strings, never floats.
- Run \`bun run test\` after every change.
`,
  },
  {
    name: 'api-review-checklist',
    description: 'Review checklist for billing changes: rounding, currency, idempotency, audit trail.',
    content: `---
name: api-review-checklist
description: Review checklist for billing changes.
---

# Billing review checklist

1. Money uses Decimal end to end. No floats.
2. Rounding happens once, at the total, half-even.
3. Every mutation is idempotent by invoice id.
4. Changes to tax rates reference the regulation.
`,
  },
];

const mcpBlueprints = [
  { name: 'GitHub', transport: 'streamable-http', url: 'https://api.githubcopilot.com/mcp/' },
  {
    name: 'Postgres (read-only)',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres', 'postgresql://localhost/northwind'],
  },
];

const preferredFreeModels = ['nvidia/nemotron-3-super-120b-a12b:free', 'nex-agi/nex-n2.5-pro:free', 'cohere/north-mini-code:free'];

/** Free OpenRouter slugs rotate; pick one that currently exists and supports tool calls. */
async function pickFreeToolModel(apiKey) {
  try {
    const response = await fetch('https://openrouter.ai/api/v1/models', { headers: { authorization: `Bearer ${apiKey}` } });
    const { data } = await response.json();
    const free = data.filter((model) => model.id.endsWith(':free') && (model.supported_parameters ?? []).includes('tools'));
    return (
      preferredFreeModels.find((slug) => free.some((model) => model.id === slug)) ??
      free.sort((a, b) => (b.context_length ?? 0) - (a.context_length ?? 0))[0]?.id ??
      preferredFreeModels[0]
    );
  } catch {
    return preferredFreeModels[0];
  }
}

/**
 * Preferred execution: a paid coding agent over ACP (Cursor by default, Kiro via LILKA_DEMO_ACP=kiro-cli).
 * Installs from the registry into ~/.lilka/acp/<id> (shared with the developer's main instance, so an existing
 * login is reused) and verifies the handshake before committing to it. Set LILKA_DEMO_ACP=none to skip.
 */
async function configureAcp(trpc, log) {
  const registryId = process.env.LILKA_DEMO_ACP ?? 'cursor';
  if (registryId === 'none') return null;
  try {
    const existing = (await trpc.query('acpRouter.queryAcpProviders')).find((provider) => provider.registryId === registryId);
    const provider = existing ?? (await trpc.mutate('acpRouter.installFromRegistry', { registryId }));
    const check = await trpc.mutate('acpRouter.testAcpProvider', { id: provider.id });
    if (!check.ok) throw new Error(check.error ?? 'handshake failed');
    log(`acp: ${provider.name} (${registryId})`);
    return provider;
  } catch (error) {
    log(`acp skipped (${registryId}): ${error.message}`);
    return null;
  }
}

export async function configureModel(trpc, log) {
  const providers = await trpc.query('providerRouter.queryProviders');
  const zen = providers.find((provider) => provider.name === 'opencode');
  const zenKey = process.env.LILKA_DEMO_ZEN_KEY ?? process.env.opencode_zen_api_key ?? process.env.OPENCODE_ZEN_API_KEY;
  if (zen && zenKey) {
    await trpc.mutate('providerRouter.updateProvider', { id: zen.id, apiKey: zenKey });
    const preferred = process.env.LILKA_DEMO_MODEL ?? 'deepseek-v4-flash-free';
    const models = await trpc.query('modelRouter.queryModelsByProvider', { providerId: zen.id });
    const model =
      models.find((candidate) => candidate.name === preferred) ??
      (await trpc.mutate('modelRouter.createModel', {
        providerId: zen.id,
        name: preferred,
        supportsTools: true,
        supportsStreaming: true,
        contextWindow: 128_000,
      }));
    log(`model: ${model.name} (${zen.name})`);
    return model;
  }
  const openrouter = providers.find((provider) => provider.name === 'openrouter');
  const apiKey = process.env.LILKA_DEMO_OPENROUTER_KEY ?? process.env.openrouter_api_key ?? process.env.OPENROUTER_API_KEY;
  if (openrouter && apiKey) {
    await trpc.mutate('providerRouter.updateProvider', { id: openrouter.id, apiKey });
    const preferred = process.env.LILKA_DEMO_MODEL ?? (await pickFreeToolModel(apiKey));
    const models = await trpc.query('modelRouter.queryModelsByProvider', { providerId: openrouter.id });
    let model = models.find((candidate) => candidate.name === preferred);
    if (!model) {
      model = await trpc.mutate('modelRouter.createModel', {
        providerId: openrouter.id,
        name: preferred,
        supportsTools: true,
        supportsStreaming: true,
        contextWindow: 128_000,
      });
    }
    log(`model: ${model.name} (${openrouter.name})`);
    return model;
  }
  const models = await trpc.query('modelRouter.queryModels');
  const fallback = models[0];
  log(`model: ${fallback?.name ?? 'none'} (fallback provider)`);
  return fallback ?? null;
}

export async function seedDemo({ trpc, root, log = () => {} }) {
  const repo = ensureDemoRepository(root);
  log(`repository: ${repo}`);

  const project = await trpc.mutate('projectRouter.createProject', {
    name: 'Northwind Billing',
    emoji: '🧾',
    description: 'Invoices, tax and payment reconciliation for Northwind Traders.',
    localFolderPath: repo,
  });
  log(`project: ${project.id}`);

  // The Collector runs the recorded conversation, so it gets the paid ACP agent. The other agents stay on a
  // hosted model: native tool permissions (the "permissions" scene) only render for internal agents.
  const acp = await configureAcp(trpc, log);
  const model = await configureModel(trpc, log);
  const acpExecution = acp ? { type: 'acp', acpProviderId: acp.id, executionSequence: [{ type: 'acp', id: acp.id, registryId: acp.registryId }] } : null;
  const modelExecution = model ? { type: 'internal', modelId: model.id, executionSequence: [{ type: 'model', id: model.id }] } : null;
  const executionFor = (blueprint) =>
    (blueprint.key === 'collector' ? (acpExecution ?? modelExecution) : (modelExecution ?? acpExecution)) ?? { type: 'internal' };

  const tools = await trpc.query('toolRouter.queryTools');
  const toolByName = new Map(tools.map((tool) => [tool.name, tool]));

  const skills = {};
  for (const blueprint of skillBlueprints) {
    const skill = await trpc.mutate('skillRouter.createSkill', { ...blueprint, projectId: project.id });
    skills[blueprint.name] = skill;
  }
  log(`skills: ${Object.keys(skills).length}`);

  const mcps = {};
  for (const blueprint of mcpBlueprints) {
    try {
      mcps[blueprint.name] = await trpc.mutate('mcpRouter.createMcp', blueprint);
    } catch (error) {
      log(`mcp skipped (${blueprint.name}): ${error.message}`);
    }
  }

  const agents = {};
  for (const blueprint of agentBlueprints) {
    const toolCallPermissions = [
      ...blueprint.tools
        .map((name) => toolByName.get(name))
        .filter(Boolean)
        .map((tool) => ({ kind: 'tool', toolId: tool.id })),
      ...blueprint.skills
        .map((name) => skills[name])
        .filter(Boolean)
        .map((skill) => ({ kind: 'skill', skillId: skill.id })),
      ...blueprint.mcps
        .map((name) => mcps[name])
        .filter(Boolean)
        .map((mcp) => ({ kind: 'mcp', mcpId: mcp.id })),
    ];
    const agent = await trpc.mutate('agentRouter.createAgent', {
      name: blueprint.name,
      description: blueprint.description,
      systemPrompt: `${blueprint.systemPrompt}\n\n${languageRule}`,
      scopeType: 'project',
      scopeProjectId: project.id,
      ...executionFor(blueprint),
      temperature: 0.2,
      toolCallPermissions,
    });
    agents[blueprint.key] = agent;
    await trpc.mutate('projectRouter.linkAgent', { projectId: project.id, agentId: agent.id }).catch(() => undefined);
  }
  log(`agents: ${Object.keys(agents).length}`);

  const agency = await trpc.mutate('lineRouter.createLine', {
    name: 'Dev Task Agency',
    description: 'Collect evidence, plan, implement, review, ship. Review can send work back to Execute.',
    projectId: project.id,
  });
  await trpc.mutate('projectRouter.linkAgency', { projectId: project.id, agencyId: agency.id }).catch(() => undefined);

  const stepDefinitions = [
    {
      key: 'collect',
      name: 'Collect evidence',
      description: 'Read the files, tests and history the task touches. Output: evidence list with paths.',
      agent: 'collector',
    },
    { key: 'plan', name: 'Plan', description: 'Numbered steps with acceptance criteria. Money rounding changes are flagged for review.', agent: 'planner' },
    { key: 'execute', name: 'Execute', description: 'Apply the plan one step at a time. Run the test suite after each change.', agent: 'executor' },
    {
      key: 'review',
      name: 'Review',
      description: 'Diff versus plan. Approve, or send back to Execute with findings.',
      agent: 'reviewer',
      stepKind: 'quality_gate',
      maxRetries: 3,
    },
    { key: 'ship', name: 'Commit', description: 'Conventional Commit for the approved diff. No push, no deletes.', agent: 'commit' },
  ];
  const steps = {};
  for (const definition of stepDefinitions) {
    steps[definition.key] = await trpc.mutate('stationRouter.createStation', {
      agencyId: agency.id,
      agentId: agents[definition.agent].id,
      name: definition.name,
      description: definition.description,
      ...(definition.stepKind ? { stepKind: definition.stepKind } : {}),
      ...(definition.maxRetries ? { maxRetries: definition.maxRetries } : {}),
    });
  }
  // Every agency owns a mandatory terminal "Completed" step; the last authored step flows into it.
  const agencySteps = await trpc.query('stationRouter.queryStationsByLine', agency.id);
  const finalStep = agencySteps.find((step) => step.stepKind === 'final');
  if (finalStep) steps.completed = finalStep;
  const flow = {
    collect: ['plan'],
    plan: ['execute'],
    execute: ['review'],
    review: ['ship', 'execute'],
    ...(finalStep ? { ship: ['completed'] } : {}),
  };
  for (const [from, targets] of Object.entries(flow)) {
    await trpc.mutate('stationRouter.updateStation', { id: steps[from].id, allowedNextStepIds: targets.map((key) => steps[key].id) });
  }
  await trpc.mutate('lineRouter.updateLine', { id: agency.id, entryStepId: steps.collect.id });
  log(`agency: ${agency.id} (${Object.keys(steps).length} steps)`);

  const ids = {
    projectId: project.id,
    agencyId: agency.id,
    agentIds: Object.fromEntries(Object.entries(agents).map(([key, agent]) => [key, agent.id])),
    stepIds: Object.fromEntries(Object.entries(steps).map(([key, step]) => [key, step.id])),
    modelId: model?.id ?? null,
    acpProviderId: acp?.id ?? null,
    conversationId: null,
    repo,
  };

  if ((acp || model) && process.env.LILKA_DEMO_SKIP_CONVERSATION !== '1') {
    ids.conversationId = await runDemoConversation(trpc, ids, log);
  }
  return ids;
}

export async function runDemoConversation(trpc, ids, log) {
  const run = await trpc.mutate('messageRouter.startConversationGeneration', {
    agentId: ids.agentIds.collector,
    projectId: ids.projectId,
    kind: 'agent',
    // The Work view lists `chat` conversations; `code` ones only show up inside the code panel.
    surface: 'chat',
    title: 'Where do invoice totals get rounded?',
    userPrompt:
      'Where do we round invoice totals, and is the tax service consistent with the rule in docs/rounding.md? Quote the exact lines, then give a short verdict.',
  });
  log(`conversation: ${run.conversationId} (run ${run.runId})`);
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    await sleep(2_000);
    const latest = await trpc.query('messageRouter.queryLatestConversationGeneration', { conversationId: run.conversationId }).catch(() => null);
    if (!latest) continue;
    if (latest.status === 'completed') {
      log('conversation completed');
      return run.conversationId;
    }
    if (latest.status === 'error' || latest.status === 'cancelled') {
      log(`conversation ended with ${latest.status}: ${latest.error ?? ''}`);
      return run.conversationId;
    }
  }
  log('conversation timed out; keeping whatever was generated');
  return run.conversationId;
}
