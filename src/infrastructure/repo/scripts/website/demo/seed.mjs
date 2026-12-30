import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { demoRepoFiles, demoRepoName, demoUnstagedFiles } from './repo-files.mjs';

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
  git(repo, ['-c', 'user.name=Harness Maintainer', '-c', 'user.email=dev@harness-engineer.example', 'add', '-A']);
  git(repo, [
    '-c',
    'user.name=Harness Maintainer',
    '-c',
    'user.email=dev@harness-engineer.example',
    'commit',
    '-q',
    '-m',
    'feat(routing): validate send_task transitions and hook scopes',
  ]);
  for (const [relativePath, content] of Object.entries(demoUnstagedFiles)) {
    const target = join(repo, relativePath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return repo;
}

// ACP agents (Cursor, Kiro) may carry the developer's personal rules; the recordings must stay in English.
const languageRule = 'Always answer in English, regardless of any personal or workspace rule that says otherwise.';

const agentBlueprints = [
  {
    key: 'collector',
    name: 'Explorer',
    description: 'Gathers files, hook definitions, and git history relevant to a task before planning.',
    systemPrompt: `You are the Explorer for the harness-engineer repository.

Your only job is evidence. Find the files, hooks, tests, and recent commits that matter, read them, and report exact paths and line references.

Rules:
- Never propose changes. Never edit files.
- Quote the code you rely on and finish with a short "Evidence" list.`,
    tools: ['file_read', 'file_read_range', 'file_search', 'file_find', 'file_list', 'git_log', 'git_diff'],
    skills: [],
    mcps: ['GitHub'],
  },
  {
    key: 'planner',
    name: 'Planner',
    description: 'Turns collected evidence into a numbered plan with explicit acceptance criteria.',
    systemPrompt: `You are the Planner. Receive evidence from Explorer and produce a numbered implementation plan.

Name each file to change, what changes, and how it will be verified.`,
    tools: ['file_read'],
    skills: ['harness-review-checklist'],
    mcps: [],
  },
  {
    key: 'executor',
    name: 'Builder',
    description: 'Implements the plan step by step and runs tests after each change.',
    systemPrompt: `You are the Builder. Follow the Planner steps in order and run tests after every file change.`,
    tools: ['file_read', 'file_write', 'file_replace_text', 'file_create', 'run_shell'],
    skills: ['typescript-testing'],
    mcps: [],
  },
  {
    key: 'reviewer',
    name: 'Reviewer',
    description: 'Reviews the diff against the plan. Approves or sends it back via send_task with findings.',
    systemPrompt: `You are the Reviewer. Compare the diff with the plan and evidence. Return specific findings or approve.`,
    tools: ['file_read', 'git_diff', 'file_search'],
    skills: ['harness-review-checklist'],
    mcps: ['GitHub'],
  },
  {
    key: 'commit',
    name: 'Release Gate',
    description: 'Prepares a Conventional Commit for an approved diff. Cannot delete or force-push.',
    systemPrompt: `You are the Release Gate. Write one Conventional Commit message explaining why.`,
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

Format: \`type(scope): summary\` in lowercase, imperative, under 72 characters.
`,
  },
  {
    name: 'typescript-testing',
    description: 'Unit test conventions for harness-engineer routing and hook validation.',
    content: `---
name: typescript-testing
description: Unit test conventions for harness-engineer.
---

# TypeScript testing

- Test allowed transitions, retry budgets, and denied ACL paths explicitly.
- Run \`bun run test\` after every change.
`,
  },
  {
    name: 'harness-review-checklist',
    description: 'Review checklist for send_task transitions, ACL policies, and scoped hooks.',
    content: `---
name: harness-review-checklist
description: Review checklist for harness-engineer changes.
---

# Harness review checklist

1. Every transition validates allowedNextStepIds and retry limits.
2. Tool permissions follow least privilege per station.
3. Hook precedence respects Subproject > Project > User.
`,
  },
];

const mcpBlueprints = [
  { name: 'GitHub', transport: 'streamable-http', url: 'https://api.githubcopilot.com/mcp/' },
  {
    name: 'Postgres (read-only)',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres', 'postgresql://localhost/harness_engineer'],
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

  try {
    const themes = await trpc.query('appearanceThemeRouter.queryAppearanceThemes');
    const darkTheme = themes.find((theme) => theme.name === 'Lilka Dark');
    if (darkTheme) {
      await trpc.mutate('appearanceThemeRouter.activateAppearanceTheme', { id: darkTheme.id });
      log(`theme: ${darkTheme.name} (${darkTheme.id})`);
    }
  } catch (error) {
    log(`theme activation skipped: ${error.message}`);
  }

  const project = await trpc.mutate('projectRouter.createProject', {
    name: 'harness-engineer',
    description: 'Explicit agent harness, tool ACLs, and Line routing runtime.',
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
    name: 'Feature Delivery Line',
    description: 'Explore evidence, plan, build, review, and pause at a human release gate. Review routes back to Plan via send_task.',
    projectId: project.id,
  });
  await trpc.mutate('projectRouter.linkAgency', { projectId: project.id, agencyId: agency.id }).catch(() => undefined);

  const stepDefinitions = [
    {
      key: 'collect',
      name: 'Evidence',
      description: 'Read source files, hooks, and git history. Output: evidence list with exact paths.',
      agent: 'collector',
    },
    { key: 'plan', name: 'Plan', description: 'Numbered steps with acceptance criteria and ACL scope.', agent: 'planner' },
    { key: 'execute', name: 'Build', description: 'Apply the plan step by step. Run tests after each change.', agent: 'executor' },
    {
      key: 'review',
      name: 'Review',
      description: 'Diff versus plan. Approve to Release Sign-off, or return to Plan via send_task with findings.',
      agent: 'reviewer',
      stepKind: 'quality_gate',
      maxRetries: 3,
    },
    {
      key: 'ship',
      name: 'Release Sign-off',
      description: 'Human review gate preserving the worktree before committing or shipping.',
      agent: 'commit',
      stepKind: 'human_gate',
    },
  ];
  const steps = {};
  for (const definition of stepDefinitions) {
    steps[definition.key] = await trpc.mutate('stationRouter.createStation', {
      agencyId: agency.id,
      ...(definition.stepKind === 'human_gate' ? {} : { agentId: agents[definition.agent].id }),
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
    review: ['ship', 'plan'],
    ...(finalStep ? { ship: ['completed', 'plan'] } : {}),
  };
  for (const [from, targets] of Object.entries(flow)) {
    await trpc.mutate('stationRouter.updateStation', { id: steps[from].id, allowedNextStepIds: targets.map((key) => steps[key].id) });
  }
  await trpc.mutate('lineRouter.updateLine', { id: agency.id, entryStepId: steps.collect.id });
  log(`line: ${agency.id} (${Object.keys(steps).length} stations)`);

  // Seed a Knowledge Lab with real repository docs so Harness > Knowledge looks populated.
  try {
    const lab = await trpc.mutate('knowledgeLabsRouter.createLab', {
      projectId: project.id,
      name: 'Harness Architecture',
      description: 'Indexed routing invariants, ACL policies, and review checklists.',
    });
    const source1 = await trpc.mutate('knowledgeLabsRouter.addSource', {
      labId: lab.id,
      projectId: project.id,
      sourceType: 'file',
      name: 'Station routing rules',
      uri: 'docs/routing.md',
    });
    const source2 = await trpc.mutate('knowledgeLabsRouter.addSource', {
      labId: lab.id,
      projectId: project.id,
      sourceType: 'file',
      name: 'Per-station ACL policy',
      uri: 'docs/acl-policy.md',
    });
    await trpc.mutate('knowledgeLabsRouter.processSource', { id: source1.id, projectId: project.id }).catch(() => undefined);
    await trpc.mutate('knowledgeLabsRouter.processSource', { id: source2.id, projectId: project.id }).catch(() => undefined);
    log(`knowledge lab: ${lab.id}`);
  } catch (error) {
    log(`knowledge lab skipped: ${error.message}`);
  }

  // Seed two non-running Line tasks so Workspace > Lines shows populated runs/tasks.
  for (const taskSeed of [
    {
      title: 'Enforce requireEvidence on execute -> review',
      input: 'Add requireEvidence check to validateTransition and unit tests in test/send-task.test.ts.',
    },
    {
      title: 'Audit hook scope precedence resolver',
      input: 'Verify Subproject > Project > User precedence in src/hooks/evaluate-hooks.ts.',
    },
  ]) {
    await trpc
      .mutate('taskRouter.createTask', {
        type: 'agency',
        title: taskSeed.title,
        input: taskSeed.input,
        agencyId: agency.id,
        projectId: project.id,
        autoStart: false,
      })
      .catch((error) => log(`task skipped (${taskSeed.title}): ${error.message}`));
  }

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
