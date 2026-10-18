import { deepStrictEqual, equal, notEqual, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { eventually, mutate, rpc } from './client.mjs';
import { compose, docker, report, withSharedSyncBarrier } from './docker.mjs';

export async function runScenarios() {
  await mkdir(report, { recursive: true });
  const results = [];
  const scenario = async (name, run) => {
    const start = Date.now();
    try {
      await run();
      results.push({ name, status: 'passed', ms: Date.now() - start });
    } catch (error) {
      results.push({ name, status: 'failed', ms: Date.now() - start, error: String(error) });
      throw error;
    } finally {
      console.log(JSON.stringify(results.at(-1)));
      await mkdir(report, { recursive: true });
      await writeFile(`${report}/scenarios.json`, JSON.stringify(results, null, 2));
    }
  };
  const projects = {};
  const accounts = {};
  await scenario('mount boundary and clean image', async () => {
    const mounts = {};
    for (const instance of ['a', 'b']) {
      const check = await compose(
        [
          'exec',
          '-T',
          `lilka-${instance}`,
          'bun',
          '-e',
          "console.log(JSON.stringify({home:process.env.HOME,data:process.env.LILKA_DATA_DIR,env:process.env.PRIVATE_ENV_TOKEN,hostEnv:await Bun.file('/app/src/infrastructure/env/.env').exists()}))",
        ],
        { capture: true },
      );
      const state = JSON.parse(check.output);
      equal(state.home, '/home/lilka');
      equal(state.data, '/home/lilka/.lilka');
      equal(state.env, `synthetic-private-env-${instance.toUpperCase()}`);
      equal(state.hostEnv, false);
      const gitIdentity = await compose(['exec', '-T', `lilka-${instance}`, 'git', 'config', '--global', 'user.email'], { capture: true });
      equal(gitIdentity.output.trim(), `sharing-${instance}@example.invalid`);
      const id = (await compose(['ps', '-q', `lilka-${instance}`], { capture: true })).output.trim();
      mounts[instance] = JSON.parse((await docker(['inspect', id], { capture: true })).output)[0].Mounts;
    }
    const source = (instance, destination) => mounts[instance].find((mount) => mount.Destination === destination)?.Name;
    notEqual(source('a', '/home/lilka'), source('b', '/home/lilka'));
    for (const destination of ['/workspace', '/workspace/.agents']) {
      ok(source('a', destination));
      equal(source('a', destination), source('b', destination));
    }
    equal(mounts.a.length, 3);
    equal(mounts.b.length, 3);
  });
  await scenario('independent installations and accounts', async () => {
    for (const instance of ['a', 'b']) {
      accounts[instance] = crypto.randomUUID();
      await mutate(instance, 'userSettingsRouter.syncActiveAccount', { userId: accounts[instance], displayName: `Account ${instance.toUpperCase()}` });
      projects[instance] = await mutate(instance, 'projectRouter.createProject', {
        name: `Shared project ${instance}`,
        localFolderPath: '/workspace',
        useRtk: false,
      });
    }
    notEqual(projects.a.id, projects.b.id);
    const a = await rpc('a', 'userSettingsRouter.queryUserSettings');
    const b = await rpc('b', 'userSettingsRouter.queryUserSettings');
    notEqual(a.id, b.id);
    equal(a.activeAccountId, accounts.a);
    equal(b.activeAccountId, accounts.b);
    await mutate('a', 'userSettingsRouter.updateUserSettings', { id: a.id, interfaceLanguage: 'pt', defaultTemperature: 0.123 });
    await mutate('b', 'userSettingsRouter.updateUserSettings', { id: b.id, interfaceLanguage: 'en', defaultTemperature: 0.456 });
    equal((await rpc('a', 'userSettingsRouter.queryUserSettings')).defaultTemperature, 0.123);
    equal((await rpc('b', 'userSettingsRouter.queryUserSettings')).defaultTemperature, 0.456);
    await writeFile(`${report}/context.json`, JSON.stringify({ projects, accounts }, null, 2));
  });
  await scenario('adopt shared portable root through product APIs', async () => {
    await mutate('a', 'harnessRouter.initialize', { projectId: projects.a.id });
    await mutate('b', 'harnessRouter.setSharing', { projectId: projects.b.id, enabled: true });
    for (const instance of ['a', 'b']) {
      const status = await rpc(instance, 'harnessRouter.status', { id: projects[instance].id });
      equal(status.portable.sync.enabled, true);
      equal(status.portable.root, '/workspace/.agents');
    }
  });
  let agentA;
  let agentB;
  const listAgents = (instance) => rpc(instance, 'agentRouter.queryAgentsByProject', { projectId: projects[instance].id });
  await scenario('A creates agent; B observes without reconcile or restart', async () => {
    agentA = await mutate('a', 'agentRouter.createAgent', {
      name: 'Shared Agent X',
      description: 'owned by project',
      systemPrompt: 'Use shared evidence.',
      scopeType: 'project',
      scopeProjectId: projects.a.id,
      temperature: 0.3,
      topP: 0.8,
      presencePenalty: 0.2,
      frequencyPenalty: 0.1,
      reasoningEffort: 0.5,
    });
    agentB = (
      await eventually(
        'B sees Agent X',
        () => listAgents('b'),
        (agents) => agents.some((agent) => agent.name === agentA.name),
      )
    ).find((agent) => agent.name === agentA.name);
    for (const field of [
      'name',
      'description',
      'systemPrompt',
      'temperature',
      'topP',
      'presencePenalty',
      'frequencyPenalty',
      'reasoningEffort',
      'toolUseMode',
      'skillUseMode',
      'mcpUseMode',
      'toolExecutionMode',
      'contextStrategy',
    ])
      equal(agentB[field], agentA[field], field);
  });
  await scenario('B edits agent; A observes every portable field', async () => {
    await mutate('b', 'agentRouter.updateAgent', { id: agentB.id, description: 'edited by B', systemPrompt: 'Second revision', temperature: 0.7 });
    const updated = await eventually(
      'A sees B edit',
      () => rpc('a', 'agentRouter.queryAgentById', { id: agentA.id }),
      (agent) => agent.description === 'edited by B',
    );
    equal(updated.systemPrompt, 'Second revision');
    equal(updated.temperature, 0.7);
  });
  let agencyA;
  let agencyB;
  await scenario('agencies: graph, agent references and structural edits', async () => {
    agencyA = await mutate('a', 'agencyRouter.createAgency', {
      name: 'Shared Agency',
      description: 'Two-installation workflow',
      projectId: projects.a.id,
      outputFormat: 'md',
    });
    await mutate('a', 'stepRouter.createStep', {
      agencyId: agencyA.id,
      agentId: agentA.id,
      name: 'Review',
      description: 'Review shared evidence',
      maxRetries: 3,
    });
    agencyB = (
      await eventually(
        'B imports agency graph',
        () => rpc('b', 'agencyRouter.queryAgenciesByProject', { projectId: projects.b.id }),
        (items) => items.some((item) => item.name === agencyA.name),
      )
    ).find((item) => item.name === agencyA.name);
    const stepsB = await eventually(
      'B imports steps',
      () => rpc('b', 'stepRouter.queryStepsByAgency', agencyB.id),
      (steps) => steps.length === 3,
    );
    equal(stepsB.find((step) => step.name === 'Review').agentId, agentB.id);
    equal(stepsB.find((step) => step.name === 'Review').maxRetries, 3);
    await mutate('b', 'stepRouter.updateStep', {
      id: stepsB.find((step) => step.name === 'Review').id,
      name: 'Review revised',
      description: 'Updated in B',
      maxRetries: 5,
    });
    await mutate('b', 'stepRouter.createStep', {
      agencyId: agencyB.id,
      agentId: agentB.id,
      name: 'Publish',
      parentId: stepsB.find((step) => step.name === 'Review').id,
    });
    const stepsA = await eventually(
      'A imports structural edit',
      () => rpc('a', 'stepRouter.queryStepsByAgency', agencyA.id),
      (steps) => steps.length === 4 && steps.some((step) => step.name === 'Review revised'),
    );
    equal(stepsA.find((step) => step.name === 'Review revised').maxRetries, 5);
    equal(stepsA.find((step) => step.name === 'Publish').parentId, stepsA.find((step) => step.name === 'Review revised').id);
    const versionB = await mutate('b', 'agencyVersionRouter.saveAsNewVersion', { agencyId: agencyB.id });
    const versionsA = await eventually(
      'A imports agency version',
      () => rpc('a', 'agencyVersionRouter.queryVersionsByAgency', { agencyId: agencyA.id }),
      (versions) => versions.some((version) => version.version === versionB.version),
    );
    const importedVersion = versionsA.find((version) => version.version === versionB.version);
    equal(importedVersion.isCurrent, versionB.isCurrent);
    equal(importedVersion.snapshotJson.name, versionB.snapshotJson.name);
    equal(importedVersion.snapshotJson.projectId, projects.a.id);
  });
  const models = {};
  const secrets = { a: `private-a-${crypto.randomUUID()}`, b: `private-b-${crypto.randomUUID()}` };
  await scenario('private provider credentials and local model binding', async () => {
    for (const instance of ['a', 'b']) {
      const provider = await mutate(instance, 'providerRouter.createProvider', {
        name: 'Sharing inference',
        baseUrl: 'http://inference:4000/v1',
        apiKey: secrets[instance],
      });
      models[instance] = await mutate(instance, 'modelRouter.createModel', {
        providerId: provider.id,
        name: 'sharing-model',
        supportsTools: true,
        supportsStreaming: true,
        contextWindow: 32000,
      });
      const other = instance === 'a' ? 'b' : 'a';
      equal(await rpc(other, 'providerRouter.queryProviderById', provider.id), null);
      const acp = await mutate(instance, 'acpRouter.createAcpProvider', {
        name: `Private ACP ${instance}`,
        command: 'bun',
        args: ['--version'],
        envData: { PRIVATE_PROVIDER_TOKEN: secrets[instance] },
      });
      ok(!(await rpc(other, 'acpRouter.queryAcpProviders')).some((item) => item.id === acp.id));
    }
    const toolsA = await rpc('a', 'toolRouter.queryTools');
    const calculate = toolsA.find((tool) => tool.name === 'calculate');
    ok(calculate, 'real built-in calculate tool exists');
    await mutate('a', 'agentRouter.updateAgent', { id: agentA.id, modelId: models.a.id, toolCallPermissions: [{ kind: 'tool', toolId: calculate.id }] });
    agentB = await eventually(
      'B binds its own model requirement',
      () => rpc('b', 'agentRouter.queryAgentById', { id: agentB.id }),
      (agent) => agent.model?.id === models.b.id && agent.toolCallPermissions.length === 1,
    );
    const scan = await compose(
      [
        'exec',
        '-T',
        'lilka-a',
        'bun',
        '-e',
        "const files=new Bun.Glob('**/*').scanSync({cwd:'/workspace/.agents',dot:true,onlyFiles:true});let text='';for(const f of files)text+=await Bun.file('/workspace/.agents/'+f).text();console.log(text)",
      ],
      { capture: true },
    );
    for (const secret of [...Object.values(secrets), 'synthetic-private-env-A', 'synthetic-private-env-B'])
      ok(!scan.output.includes(secret), 'credential must not enter shared files');
  });
  let conversation;
  const content = (message) => (typeof message.content === 'string' ? message.content : message.content.map((part) => part.text ?? '').join(''));
  const readConversation = (instance) => rpc(instance, 'conversationRouter.queryConversationById', { id: conversation.id });
  const send = async (instance, userPrompt) => {
    const run = await mutate(instance, 'messageRouter.startConversationGeneration', {
      conversationId: conversation.id,
      agentId: instance === 'a' ? agentA.id : agentB.id,
      projectId: projects[instance].id,
      userPrompt,
    });
    const final = await eventually(
      `${instance} generation completes`,
      () => rpc(instance, 'messageRouter.queryConversationGenerationRun', { runId: run.runId }),
      (state) => ['completed', 'error', 'cancelled'].includes(state.status),
      20_000,
    );
    equal(final.status, 'completed', JSON.stringify(final));
    return final;
  };
  await scenario('conversation A→B→A: real generation and durable messages', async () => {
    conversation = await mutate('a', 'conversationRouter.createConversation', {
      title: 'Shared conversation',
      kind: 'agent',
      projectId: projects.a.id,
      targetId: agentA.id,
    });
    await send('a', 'first from A; calculate 2+2');
    await eventually(
      'B lists conversation',
      () => rpc('b', 'conversationRouter.queryConversations', { projectId: projects.b.id }),
      (items) => items.some((item) => item.id === conversation.id),
    );
    const firstB = await eventually(
      'B reads complete first exchange',
      () => readConversation('b'),
      (value) => value.messages.length === 2,
    );
    equal(firstB.id, conversation.id);
    equal(firstB.projectId, projects.b.id);
    equal(firstB.targetId, agentB.id);
    equal(firstB.messages.find((message) => content(message) === 'first from A; calculate 2+2').authorId, accounts.a);
    const toolParts = firstB.messages.flatMap((message) => message.streamParts ?? []);
    const toolCall = toolParts.find((part) => part.type === 'tool-call' && part.toolName === 'calculate');
    ok(toolCall, 'B receives durable calculate tool-call');
    const toolResult = toolParts.find((part) => part.type === 'tool-result' && part.toolCallId === toolCall.toolCallId);
    ok(toolResult, 'B receives result for the same tool-call ID');
    equal(toolResult.output, '4', 'B receives the actual mathematical result');
    equal(
      toolParts.some((part) => part.type === 'tool-error'),
      false,
    );
    // Checkout paths and execution choices are private. B makes the same
    // explicit selection required by the UI when opening an imported chat.
    equal(await rpc('b', 'worktreeRouter.getOwnerWorkspace', { kind: 'conversation', id: conversation.id }), null);
    const workspaceB = await rpc('b', 'worktreeRouter.listProjectWorktrees', { projectId: projects.b.id });
    await mutate('b', 'worktreeRouter.setOwnerWorkspace', {
      kind: 'conversation',
      id: conversation.id,
      selection: { version: 1, members: workspaceB.repositories.map((repository) => repository.worktrees.find((worktree) => worktree.isMain)) },
    });
    await send('b', 'continuation from B');
    const nextA = await eventually(
      'A reads continuation',
      () => readConversation('a'),
      (value) => value.messages.length === 4,
    );
    equal(nextA.messages.find((message) => content(message) === 'continuation from B').authorId, accounts.b);
    await send('a', 'new information from A');
    const nextB = await eventually(
      'B reads new information',
      () => readConversation('b'),
      (value) => value.messages.length === 6,
    );
    const next = await readConversation('a');
    deepStrictEqual(
      nextB.messages.map((message) => ({ id: message.id, role: message.role, content: message.content, createdAt: message.createdAt })),
      next.messages.map((message) => ({ id: message.id, role: message.role, content: message.content, createdAt: message.createdAt })),
    );
    equal(new Set(nextB.messages.map((message) => message.id)).size, 6);
    deepStrictEqual(
      nextB.messages.map((message) => message.role),
      ['user', 'assistant', 'user', 'assistant', 'user', 'assistant'],
    );
    ok(nextB.messages.every((message) => Number.isFinite(Date.parse(message.createdAt))));
  });
  await scenario('conversation metadata round-trips without changing message identity', async () => {
    const ids = (await readConversation('a')).messages.map((message) => message.id);
    await mutate('b', 'conversationRouter.updateConversation', { id: conversation.id, title: 'Renamed in B', archived: true });
    const archived = await eventually(
      'A receives B title and archived state',
      () => readConversation('a'),
      (value) => value.title === 'Renamed in B' && value.archived === true,
    );
    deepStrictEqual(
      archived.messages.map((message) => message.id),
      ids,
    );
    await mutate('a', 'conversationRouter.updateConversation', { id: conversation.id, title: 'Restored in A', archived: false });
    const restored = await eventually(
      'B receives A title and restored state',
      () => readConversation('b'),
      (value) => value.title === 'Restored in A' && value.archived === false,
    );
    deepStrictEqual(
      restored.messages.map((message) => message.id),
      ids,
    );
  });
  await scenario('private checkout selection cannot overwrite shared conversation metadata', async () => {
    const selectionB = await rpc('b', 'worktreeRouter.getOwnerWorkspace', { kind: 'conversation', id: conversation.id });
    ok(selectionB, 'B has its independently selected checkout');
    const title = 'Public title survives private checkout selection';
    await mutate('a', 'conversationRouter.updateConversation', { id: conversation.id, title });
    // Use the real private workspace mutation immediately after the public edit,
    // without waiting for B to import it or explicitly invoking reconciliation.
    await mutate('b', 'worktreeRouter.setOwnerWorkspace', { kind: 'conversation', id: conversation.id, selection: selectionB });
    await eventually(
      'both replicas retain the public title after B updates only private state',
      () => Promise.all([readConversation('a'), readConversation('b')]),
      (values) => values.every((value) => value.title === title),
    );
    deepStrictEqual(await rpc('b', 'worktreeRouter.getOwnerWorkspace', { kind: 'conversation', id: conversation.id }), selectionB);
  });
  await scenario('simultaneous conversation appends preserve both exchanges', async () => {
    await Promise.all([send('a', 'concurrent A'), send('b', 'concurrent B')]);
    const convergedA = await eventually(
      'A retains concurrent appends',
      () => readConversation('a'),
      (value) => value.messages.length === 10,
    );
    const convergedB = await eventually(
      'B retains concurrent appends',
      () => readConversation('b'),
      (value) => value.messages.length === 10,
    );
    deepStrictEqual(
      convergedA.messages.map((message) => message.id),
      convergedB.messages.map((message) => message.id),
    );
    equal(new Set(convergedA.messages.map((message) => message.id)).size, 10);
    for (const marker of ['concurrent A', 'concurrent B']) equal(convergedA.messages.filter((message) => content(message) === marker).length, 1);
  });
  const resources = await import('./resource-scenarios.mjs');
  await resources.runResourceScenarios({ scenario, projects, rpc, mutate, eventually });
  await scenario('restart and recreation recover from durable private and shared state', async () => {
    await compose(['stop', 'lilka-b']);
    await mutate('a', 'agentRouter.updateAgent', { id: agentA.id, description: 'updated while B offline' });
    await send('a', 'message while B offline');
    await compose(['up', '-d', '--force-recreate', '--wait', 'lilka-b']);
    await eventually(
      'recreated B catches up',
      () => rpc('b', 'agentRouter.queryAgentById', { id: agentB.id }),
      (agent) => agent.description === 'updated while B offline',
    );
    await eventually(
      'recreated B retains full history',
      () => readConversation('b'),
      (value) => value.messages.length === 12,
    );
    await compose(['up', '-d', '--force-recreate', '--wait', 'lilka-a']);
    equal((await readConversation('a')).messages.length, 12);
    await compose(['up', '-d', '--force-recreate', '--wait', 'lilka-a', 'lilka-b']);
    for (const instance of ['a', 'b']) {
      equal((await readConversation(instance)).messages.length, 12);
      equal((await rpc(instance, 'userSettingsRouter.queryUserSettings')).activeAccountId, accounts[instance]);
      equal((await rpc(instance, 'userSettingsRouter.queryUserSettings')).defaultTemperature, instance === 'a' ? 0.123 : 0.456);
      const integrity = await compose(
        [
          'exec',
          '-T',
          `lilka-${instance}`,
          'bun',
          '-e',
          "const {Database}=await import('bun:sqlite');const d=new Database(process.env.LILKA_DATABASE_PATH,{readonly:true});console.log(JSON.stringify(d.query('PRAGMA integrity_check').all()));d.close()",
        ],
        { capture: true },
      );
      deepStrictEqual(JSON.parse(integrity.output), [{ integrity_check: 'ok' }]);
    }
  });
  await scenario('SIGKILL after concurrent writes recovers acknowledged resources', async () => {
    const reader = compose(
      [
        'exec',
        '-T',
        'lilka-a',
        'bun',
        '-e',
        "for(let i=0;i<200;i++){JSON.parse(await Bun.file('/workspace/.agents/lilka.json').text());await Bun.sleep(10)}console.log('200 complete manifest reads')",
      ],
      { capture: true },
    );
    const acknowledged = [];
    const requests = Array.from({ length: 8 }, (_, index) =>
      mutate('b', 'agentRouter.createAgent', {
        name: `Crash recovery ${index}`,
        description: 'durable payload '.repeat(800),
        scopeType: 'project',
        scopeProjectId: projects.b.id,
      }).then((agent) => {
        acknowledged.push(agent);
        return agent;
      }),
    );
    await Promise.any(requests);
    await compose(['kill', '-s', 'SIGKILL', 'lilka-b']);
    const outcomes = await Promise.allSettled(requests);
    equal((await reader).output.trim(), '200 complete manifest reads');
    await compose(['up', '-d', '--force-recreate', '--wait', 'lilka-b']);
    ok(acknowledged.length > 0);
    for (const agent of acknowledged) {
      equal((await rpc('b', 'agentRouter.queryAgentById', { id: agent.id })).description, agent.description);
      await eventually(
        `A recovers acknowledged ${agent.name}`,
        () => listAgents('a'),
        (agents) => agents.some((item) => item.name === agent.name && item.description === agent.description),
      );
    }
    await writeFile(
      `${report}/crash-recovery.json`,
      JSON.stringify({ acknowledged: acknowledged.map((agent) => agent.id), outcomes: outcomes.map((value) => value.status) }, null, 2),
    );
  });
  await scenario('container death during real generation reports interruption and preserves durable input', async () => {
    const interrupted = await mutate('b', 'conversationRouter.createConversation', {
      title: 'Crash in-flight generation',
      kind: 'agent',
      projectId: projects.b.id,
      targetId: agentB.id,
    });
    const run = await mutate('b', 'messageRouter.startConversationGeneration', {
      conversationId: interrupted.id,
      agentId: agentB.id,
      projectId: projects.b.id,
      userPrompt: 'CRASH_DURING_INFERENCE durable user input',
    });
    await eventually(
      'external inference is actually in flight',
      async () => {
        const response = await compose(
          ['exec', '-T', 'lilka-b', 'bun', '-e', "console.log(await (await fetch('http://inference:4000/held-requests')).text())"],
          { capture: true },
        );
        return JSON.parse(response.output);
      },
      (requests) => requests.some((value) => value.includes('CRASH_DURING_INFERENCE')),
      4_000,
    );
    equal((await rpc('b', 'messageRouter.queryConversationGenerationRun', { runId: run.runId })).status, 'running');
    await compose(['kill', '-s', 'SIGKILL', 'lilka-b']);
    await compose(['up', '-d', '--force-recreate', '--wait', 'lilka-b']);
    const recovered = await rpc('b', 'messageRouter.queryConversationGenerationRun', { runId: run.runId });
    equal(recovered.status, 'error');
    equal(recovered.errorCode, 'runtime_restart');
    equal(recovered.canResend, true);
    const local = await rpc('b', 'conversationRouter.queryConversationById', { id: interrupted.id });
    equal(local.messages.filter((message) => content(message) === 'CRASH_DURING_INFERENCE durable user input').length, 1);
    await eventually(
      'A imports durable user input after interrupted generation',
      () => rpc('a', 'conversationRouter.queryConversations', { projectId: projects.a.id }),
      (items) => items.some((item) => item.id === interrupted.id),
    );
    const remote = await eventually(
      'A imports the exact durable user message after interrupted generation',
      () => rpc('a', 'conversationRouter.queryConversationById', { id: interrupted.id }),
      (value) => value.messages.filter((message) => content(message) === 'CRASH_DURING_INFERENCE durable user input').length === 1,
    );
    const remoteInput = remote.messages.find((message) => content(message) === 'CRASH_DURING_INFERENCE durable user input');
    equal(remoteInput.id, local.messages.find((message) => content(message) === 'CRASH_DURING_INFERENCE durable user input').id);
    equal(remoteInput.lifecycleStatus, 'completed');
    ok(remote.messages.every((message) => !['accepted', 'generating'].includes(message.lifecycleStatus)));
  });
  await scenario('shared symlinks cannot expose installation-private state', async () => {
    await compose([
      'exec',
      '-T',
      'lilka-a',
      'bun',
      '-e',
      "const fs=await import('node:fs/promises');await fs.mkdir('/workspace/.agents/lilka-agents/security',{recursive:true});await fs.symlink('/home/lilka/.lilka/lilka.db','/workspace/.agents/lilka-agents/security/outside.md')",
    ]);
    for (const instance of ['a', 'b']) {
      const rejected = await eventually(
        `${instance} rejects private symlink`,
        () => rpc(instance, 'harnessRouter.status', { id: projects[instance].id }),
        (status) => Boolean(status.portable.sync.error),
      );
      ok(/symlink|boundary|escapes/i.test(rejected.portable.sync.error));
    }
    await compose(['exec', '-T', 'lilka-a', 'bun', '-e', "await (await import('node:fs/promises')).unlink('/workspace/.agents/lilka-agents/security/outside.md')"]);
    for (const instance of ['a', 'b'])
      await eventually(
        `${instance} recovers after invalid external file is removed`,
        () => rpc(instance, 'harnessRouter.status', { id: projects[instance].id }),
        (status) => !status.portable.sync.error,
      );
  });
  await scenario('external agent file edits and removal refresh shared resources', async () => {
    // A disappearing ordinary resource is represented by a shared tombstone.
    const transient = await mutate('a', 'agentRouter.createAgent', {
      name: 'External removal',
      description: 'remove through external editor',
      scopeType: 'project',
      scopeProjectId: projects.a.id,
    });
    await eventually(
      'B sees resource before external removal',
      () => listAgents('b'),
      (items) => items.some((item) => item.name === transient.name),
    );
    await compose([
      'exec',
      '-T',
      'lilka-a',
      'bun',
      '-e',
      "const fs=await import('node:fs/promises');const m=await Bun.file('/workspace/.agents/lilka.json').json();const entry=m.resources.find(r=>r.kind==='agent'&&r.id===process.argv[1]);if(!entry)throw new Error('resource not projected');const file='/workspace/.agents/'+entry.path;const source=await fs.readFile(file,'utf8');const start=source.indexOf('# System prompt\\n');const end=source.indexOf('\\n# Lilka configuration\\n',start);if(start<0||end<0)throw new Error('agent sections missing');await fs.writeFile(file+'.external',source.slice(0,start)+'# System prompt\\n\\nExternal shared agent contract.\\n'+source.slice(end));await fs.rename(file+'.external',file)",
      transient.id,
    ]);
    for (const instance of ['a', 'b'])
      await eventually(
        `${instance} refreshes externally edited agent prompt`,
        () => listAgents(instance),
        (items) => items.some((item) => item.name === transient.name && item.systemPrompt === 'External shared agent contract.'),
      );
    await compose([
      'exec',
      '-T',
      'lilka-a',
      'bun',
      '-e',
      "const fs=await import('node:fs/promises');const m=await Bun.file('/workspace/.agents/lilka.json').json();const entry=m.resources.find(r=>r.kind==='agent'&&r.id===process.argv[1]);if(!entry)throw new Error('resource not projected');await fs.unlink('/workspace/.agents/'+entry.path)",
      transient.id,
    ]);
    for (const instance of ['a', 'b'])
      await eventually(
        `${instance} observes external deletion`,
        () => listAgents(instance),
        (items) => !items.some((item) => item.name === transient.name),
      );
  });
  await scenario('unknown external manifest version fails closed and recovers without losing local state', async () => {
    const before = await Promise.all(['a', 'b'].map((instance) => listAgents(instance)));
    await compose([
      'exec',
      '-T',
      'lilka-a',
      'bun',
      '-e',
      "const fs=await import('node:fs/promises');const file='/workspace/.agents/lilka.json';const original=await fs.readFile(file,'utf8');await fs.writeFile('/tmp/sharing-manifest-backup.json',original);const manifest=JSON.parse(original);manifest.schemaVersion=999;await fs.writeFile(file+'.external',JSON.stringify(manifest));await fs.rename(file+'.external',file)",
    ]);
    try {
      for (const instance of ['a', 'b']) {
        await eventually(
          `${instance} refuses an unsupported portable schema`,
          () => rpc(instance, 'harnessRouter.status', { id: projects[instance].id }).catch((error) => ({ rejected: String(error) })),
          (status) =>
            status.state === 'incompatible' || /schemaVersion|Invalid input|incompatible/i.test(status.rejected ?? status.portable?.sync?.error ?? ''),
        );
        const agents = await listAgents(instance);
        deepStrictEqual(agents.map((agent) => agent.id).sort(), before[instance === 'a' ? 0 : 1].map((agent) => agent.id).sort());
      }
      const manifest = await compose(
        ['exec', '-T', 'lilka-a', 'bun', '-e', "console.log((await Bun.file('/workspace/.agents/lilka.json').json()).schemaVersion)"],
        { capture: true },
      );
      equal(manifest.output.trim(), '999', 'an unsupported manifest must not be silently rewritten');
    } finally {
      await compose([
        'exec',
        '-T',
        'lilka-a',
        'bun',
        '-e',
        "const fs=await import('node:fs/promises');const file='/workspace/.agents/lilka.json';await fs.copyFile('/tmp/sharing-manifest-backup.json',file+'.external');await fs.rename(file+'.external',file);await fs.unlink('/tmp/sharing-manifest-backup.json')",
      ]);
    }
    for (const instance of ['a', 'b'])
      await eventually(
        `${instance} recovers after compatible manifest restoration`,
        () => rpc(instance, 'harnessRouter.status', { id: projects[instance].id }),
        (status) => status.state !== 'incompatible' && status.portable?.sync?.enabled === true && !status.portable.sync.error,
      );
  });
  await scenario('project advisor bindings preserve local references and the full capability policy', async () => {
    const policy = {
      version: 1,
      purpose: 'Check project arithmetic',
      inputDescription: 'An explicit expression',
      expectedOutput: 'Result and evidence',
      control: 'consult',
      context: { maxChars: 4000, includeMemory: false, includeKnowledge: false },
      permissions: { toolNames: ['calculate'] },
      limits: { maxCalls: 2, maxDepth: 2, timeoutMs: 5000, maxOutputTokens: 256 },
    };
    const callerA = await mutate('a', 'agentRouter.createAgent', {
      name: 'Shared advisor caller',
      scopeType: 'project',
      scopeProjectId: projects.a.id,
      toolCallPermissions: [{ kind: 'advisor', advisorAgentId: agentA.id, advisorPolicy: policy }],
    });
    const callerB = (
      await eventually(
        'B resolves advisor to its own agent ID',
        () => listAgents('b'),
        (items) => items.some((item) => item.name === callerA.name && item.toolCallPermissions.some((permission) => permission.advisorAgentId === agentB.id)),
      )
    ).find((item) => item.name === callerA.name);
    deepStrictEqual(callerB.toolCallPermissions.find((permission) => permission.kind === 'advisor').advisorPolicy, policy);
    const revised = { ...policy, purpose: 'Review arithmetic and evidence', limits: { ...policy.limits, maxCalls: 3 } };
    await mutate('b', 'agentRouter.updateAgent', {
      id: callerB.id,
      toolCallPermissions: [{ kind: 'advisor', advisorAgentId: agentB.id, advisorPolicy: revised }],
    });
    const updatedA = await eventually(
      'A receives edited advisor policy without adopting B local IDs',
      () => rpc('a', 'agentRouter.queryAgentById', { id: callerA.id }),
      (item) => item.toolCallPermissions.some((permission) => permission.advisorPolicy?.purpose === revised.purpose),
    );
    const binding = updatedA.toolCallPermissions.find((permission) => permission.kind === 'advisor');
    equal(binding.advisorAgentId, agentA.id);
    deepStrictEqual(binding.advisorPolicy, revised);
  });
  await scenario('unsupported executable bindings fail visibly without publishing an incomplete agent', async () => {
    const privateMcp = await mutate('a', 'mcpRouter.createMcp', {
      name: 'Private MCP capability',
      transport: 'stdio',
      command: 'bun',
      args: ['--version'],
      envData: { PRIVATE_MCP_TOKEN: secrets.a },
    });
    const unsupported = await mutate('a', 'agentRouter.createAgent', {
      name: 'Unsupported MCP binding',
      scopeType: 'project',
      scopeProjectId: projects.a.id,
      toolCallPermissions: [{ kind: 'mcp', mcpId: privateMcp.id }],
    });
    try {
      await eventually(
        'A reports the unsupported dependency instead of dropping it',
        () => rpc('a', 'harnessRouter.status', { id: projects.a.id }).catch((error) => ({ rejected: String(error) })),
        (status) => /cannot preserve mcp dependency/i.test(status.rejected ?? status.portable?.sync?.error ?? ''),
      );
      equal(
        (await listAgents('b')).some((agent) => agent.name === unsupported.name),
        false,
      );
      const scan = await compose(
        [
          'exec',
          '-T',
          'lilka-a',
          'bun',
          '-e',
          "let text='';for(const f of new Bun.Glob('**/*').scanSync({cwd:'/workspace/.agents',dot:true,onlyFiles:true}))text+=await Bun.file('/workspace/.agents/'+f).text();console.log(text.includes('Unsupported MCP binding'))",
        ],
        { capture: true },
      );
      equal(scan.output.trim(), 'false', 'no incomplete executable definition may be published');
    } finally {
      await mutate('a', 'agentRouter.deleteAgent', { id: unsupported.id });
    }
    await eventually(
      'A resumes synchronization after removing unsupported binding',
      () => rpc('a', 'harnessRouter.status', { id: projects.a.id }),
      (status) => status.portable?.sync?.enabled === true && !status.portable.sync.error,
    );
  });
  await scenario('referencing a private Skill never implicitly publishes its package', async () => {
    for (const instance of ['a', 'b']) {
      const other = instance === 'a' ? 'b' : 'a';
      const name = `Private dependency ${instance}`;
      const privateSkill = await mutate(instance, 'skillRouter.saveRemoteSkill', {
        name,
        description: 'Personal instructions require an explicit project clone',
        files: [{ path: 'SKILL.md', content: `# Private\nPRIVATE_SKILL_BINDING_${instance}` }],
      });
      const boundAgent = await mutate(instance, 'agentRouter.createAgent', {
        name,
        scopeType: 'project',
        scopeProjectId: projects[instance].id,
        toolCallPermissions: [{ kind: 'skill', skillId: privateSkill.skillId }],
      });
      try {
        await eventually(
          `${instance} requires explicit project ownership before sharing a Skill`,
          () => rpc(instance, 'harnessRouter.status', { id: projects[instance].id }).catch((error) => ({ rejected: String(error) })),
          (status) => /requires a project-owned Skill/i.test(status.rejected ?? status.portable?.sync?.error ?? ''),
        );
        equal(
          (await listAgents(other)).some((agent) => agent.name === name),
          false,
        );
        equal(
          (await rpc(other, 'skillRouter.querySkills', { projectId: projects[other].id, includeGlobal: true })).some((skill) => skill.name === name),
          false,
        );
      } finally {
        await mutate(instance, 'agentRouter.deleteAgent', { id: boundAgent.id });
      }
      await eventually(
        `${instance} resumes after private Skill dependency is removed`,
        () => rpc(instance, 'harnessRouter.status', { id: projects[instance].id }),
        (status) => status.portable?.sync?.enabled === true && !status.portable.sync.error,
      );
    }
  });
  await scenario('shared files contain no private credentials, derived Knowledge, user memory or databases', async () => {
    const scan = await compose(
      [
        'exec',
        '-T',
        'lilka-a',
        'bun',
        '-e',
        "const files=[...new Bun.Glob('**/*').scanSync({cwd:'/workspace/.agents',dot:true,onlyFiles:true})];let text='';for(const file of files)text+=await Bun.file('/workspace/.agents/'+file).text();console.log(JSON.stringify({files,text}))",
      ],
      { capture: true },
    );
    const shared = JSON.parse(scan.output);
    for (const marker of [
      ...Object.values(secrets),
      'synthetic-private-env-A',
      'synthetic-private-env-B',
      'PRIVATE_DEFAULT_LAB_',
      'PRIVATE_MEMORY_',
      'PRIVATE_SKILL_BINDING_',
    ])
      equal(shared.text.includes(marker), false, `private marker must stay outside .agents: ${marker}`);
    equal(shared.text.includes('/home/lilka/.lilka'), false, 'installation-private paths must not enter portable documents');
    equal(
      shared.files.some((file) => /\.(?:sqlite|sqlite3|db)(?:-wal|-shm)?$/.test(file)),
      false,
      'derived SQLite databases remain private',
    );
  });
  await scenario('conflicting concurrent agent edits remain visible and preserve both versions', async () => {
    await withSharedSyncBarrier(() =>
      Promise.all([
        mutate('a', 'agentRouter.updateAgent', { id: agentA.id, systemPrompt: 'concurrent version A' }),
        mutate('b', 'agentRouter.updateAgent', { id: agentB.id, systemPrompt: 'concurrent version B' }),
      ]),
    );
    await eventually(
      'conflict is visible',
      () => Promise.all(['a', 'b'].map((instance) => rpc(instance, 'harnessRouter.status', { id: projects[instance].id }))),
      (statuses) => statuses.some((status) => status.portable.sync.conflicts > 0),
    );
    equal((await rpc('a', 'agentRouter.queryAgentById', { id: agentA.id })).systemPrompt, 'concurrent version A');
    equal((await rpc('b', 'agentRouter.queryAgentById', { id: agentB.id })).systemPrompt, 'concurrent version B');
    // Resolve through the same product edit APIs before testing another resource.
    await Promise.all([
      mutate('a', 'agentRouter.updateAgent', { id: agentA.id, systemPrompt: 'Reviewed shared version' }),
      mutate('b', 'agentRouter.updateAgent', { id: agentB.id, systemPrompt: 'Reviewed shared version' }),
    ]);
    await eventually(
      'reviewed agent edits clear the conflict on both installations',
      () => Promise.all(['a', 'b'].map((instance) => rpc(instance, 'harnessRouter.status', { id: projects[instance].id }))),
      (statuses) => statuses.every((status) => status.portable.sync.conflicts === 0 && !status.portable.sync.error),
    );
  });
  await scenario('concurrent conversation metadata edits preserve both versions and report conflict', async () => {
    const before = (await readConversation('a')).messages.map((message) => message.id);
    await withSharedSyncBarrier(() =>
      Promise.all([
        mutate('a', 'conversationRouter.updateConversation', { id: conversation.id, title: 'Concurrent title from A' }),
        mutate('b', 'conversationRouter.updateConversation', { id: conversation.id, title: 'Concurrent title from B' }),
      ]),
    );
    await eventually(
      'conversation metadata conflict is visible without losing either edit',
      () => Promise.all(['a', 'b'].map((instance) => rpc(instance, 'harnessRouter.status', { id: projects[instance].id }))),
      (statuses) => statuses.some((status) => /Portable conversation metadata conflict:/.test(status.portable.sync.error ?? '')),
    );
    for (const instance of ['a', 'b']) {
      const observed = await readConversation(instance);
      equal(observed.title, `Concurrent title from ${instance.toUpperCase()}`, `${instance}: preserve the acknowledged local title`);
      deepStrictEqual(
        observed.messages.map((message) => message.id),
        before,
        `${instance}: metadata conflict preserves durable messages`,
      );
    }
    await Promise.all(
      ['a', 'b'].map((instance) => mutate(instance, 'conversationRouter.updateConversation', { id: conversation.id, title: 'Reviewed conversation title' })),
    );
    await eventually(
      'matching reviewed metadata resolves the conflict on both installations',
      async () => ({
        statuses: await Promise.all(['a', 'b'].map((instance) => rpc(instance, 'harnessRouter.status', { id: projects[instance].id }))),
        conversations: await Promise.all([readConversation('a'), readConversation('b')]),
      }),
      ({ statuses, conversations }) =>
        statuses.every((status) => !status.portable.sync.error) && conversations.every((value) => value.title === 'Reviewed conversation title'),
    );
  });
  await scenario('final SQLite integrity survives concurrent writes, restart and SIGKILL', async () => {
    for (const instance of ['a', 'b']) {
      const checked = await compose(
        [
          'exec',
          '-T',
          `lilka-${instance}`,
          'bun',
          '-e',
          "const {Database}=await import('bun:sqlite');const db=new Database(process.env.LILKA_DATABASE_PATH,{readonly:true});console.log(JSON.stringify({integrity:db.query('PRAGMA integrity_check').all(),foreignKeys:db.query('PRAGMA foreign_key_check').all()}));db.close()",
        ],
        { capture: true },
      );
      deepStrictEqual(JSON.parse(checked.output), { integrity: [{ integrity_check: 'ok' }], foreignKeys: [] }, `${instance}: final database integrity`);
    }
  });
}
