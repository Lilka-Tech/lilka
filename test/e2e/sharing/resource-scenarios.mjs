import { deepStrictEqual, equal, notEqual, ok, rejects } from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { compose } from './docker.mjs';

export async function runResourceScenarios({ scenario, projects, rpc, mutate, eventually }) {
  const skills = (instance) =>
    rpc(instance, 'skillRouter.querySkills', {
      projectId: projects[instance].id,
      includeGlobal: false,
    });
  let skillA, skillB;
  await scenario('project Skills share packages and bidirectional file edits', async () => {
    skillA = await mutate('a', 'skillRouter.createSkill', {
      projectId: projects.a.id,
      name: 'Shared deployment skill',
      description: 'Shared deployment instructions',
      content: '# Deployment\nUse verified artifacts.',
    });
    skillB = (
      await eventually(
        'B sees project skill',
        () => skills('b'),
        (items) => items.some((item) => item.name === skillA.name),
      )
    ).find((item) => item.name === skillA.name);
    const files = await rpc('b', 'skillRouter.querySkillFiles', {
      skillId: skillB.id,
    });
    const instructions = files.find((file) => file.path.toLowerCase() === 'skill.md');
    ok(instructions.content.includes('verified artifacts'));
    await mutate('b', 'skillRouter.updateSkillFile', {
      id: instructions.id,
      content: '# Deployment\nB requires signed release artifacts.',
    });
    const updated = await eventually(
      'A sees B skill edit',
      () => rpc('a', 'skillRouter.querySkillFiles', { skillId: skillA.id }),
      (items) => items.some((item) => item.content.includes('B requires signed')),
    );
    equal(updated.filter((item) => item.path.toLowerCase() === 'skill.md').length, 1);
    await compose(['exec', '-T', 'lilka-a', 'git', 'init', '--quiet', '/home/lilka/private-project']);
    const unrelated = await mutate('a', 'projectRouter.createProject', {
      name: 'Private unrelated skills',
      localFolderPath: '/home/lilka/private-project',
      useRtk: false,
    });
    await mutate('a', 'skillRouter.createSkill', {
      projectId: unrelated.id,
      name: 'Private unrelated package',
      description: 'Never listed in the shared project',
    });
    equal(
      (await skills('a')).some((item) => item.name === 'Private unrelated package'),
      false,
    );
    equal(
      (await skills('b')).some((item) => item.name === 'Private unrelated package'),
      false,
    );
  });

  const labs = (instance) =>
    rpc(instance, 'knowledgeLabsRouter.queryLabs', {
      projectId: projects[instance].id,
    });
  let labA, labB, sourceA, sourceB;
  await scenario('Knowledge publishes portable source definitions and rebuilds private retrieval', async () => {
    for (const instance of ['a', 'b']) {
      const defaultLab = (await labs(instance)).find((lab) => lab.isDefault);
      ok(defaultLab);
      const privateSource = await mutate(instance, 'knowledgeLabsRouter.addSource', {
        projectId: projects[instance].id,
        labId: defaultLab.id,
        name: `Private derived evidence ${instance}`,
        sourceType: 'text',
        content: `Personal derived evidence PRIVATE_DEFAULT_LAB_${instance.toUpperCase()}_8293.`,
      });
      await mutate(instance, 'knowledgeLabsRouter.processSource', {
        projectId: projects[instance].id,
        id: privateSource.id,
      });
    }
    labA = await mutate('a', 'knowledgeLabsRouter.createLab', {
      projectId: projects.a.id,
      name: 'Shared release handbook',
      description: 'Team release evidence',
      tags: ['release'],
    });
    sourceA = await mutate('a', 'knowledgeLabsRouter.addSource', {
      projectId: projects.a.id,
      labId: labA.id,
      name: 'Cobalt release policy',
      sourceType: 'text',
      content: 'Cobalt deployment requires verified release artifacts. Reference COBALT_SHARING_6931.',
      metadata: { revision: 1, category: 'release' },
    });
    await mutate('a', 'knowledgeLabsRouter.processSource', {
      projectId: projects.a.id,
      id: sourceA.id,
    });
    labB = (
      await eventually(
        'B sees shared Knowledge lab',
        () => labs('b'),
        (items) => items.some((lab) => lab.name === labA.name),
      )
    ).find((lab) => lab.name === labA.name);
    notEqual(labA.id, labB.id);
    sourceB = (
      await eventually(
        'B indexes shared source',
        () =>
          rpc('b', 'knowledgeLabsRouter.querySources', {
            projectId: projects.b.id,
            labId: labB.id,
          }),
        (items) => items.some((item) => item.name === sourceA.name && item.status === 'ready'),
      )
    ).find((item) => item.name === sourceA.name);
    equal(sourceB.name, sourceA.name);
    equal(sourceB.metadata.category, 'release');
    for (const instance of ['a', 'b']) {
      const ownLabs = await labs(instance);
      const ownMarker = `PRIVATE_DEFAULT_LAB_${instance.toUpperCase()}_8293`;
      const otherMarker = `PRIVATE_DEFAULT_LAB_${instance === 'a' ? 'B' : 'A'}_8293`;
      const ownDefault = ownLabs.find((lab) => lab.isDefault);
      const ownEvidence = await rpc(instance, 'knowledgeLabsRouter.searchKnowledge', {
        projectId: projects[instance].id,
        labId: ownDefault.id,
        query: ownMarker,
      });
      ok(JSON.stringify(ownEvidence).includes(ownMarker));
      const leakedEvidence = await Promise.all(
        ownLabs.map((lab) =>
          rpc(instance, 'knowledgeLabsRouter.searchKnowledge', {
            projectId: projects[instance].id,
            labId: lab.id,
            query: otherMarker,
          }),
        ),
      );
      equal(leakedEvidence.flat().length, 0);
    }
    const search = await rpc('b', 'knowledgeLabsRouter.searchKnowledge', {
      projectId: projects.b.id,
      labId: labB.id,
      query: 'Cobalt',
    });
    ok(JSON.stringify(search).includes('Cobalt deployment requires verified release artifacts. Reference COBALT_SHARING_6931.'));
    const versions = await rpc('b', 'knowledgeLabsRouter.querySourceVersions', {
      projectId: projects.b.id,
      labId: labB.id,
      sourceId: sourceB.id,
      limit: 10,
    });
    equal(versions.items.length, 1);
    await mutate('b', 'knowledgeLabsRouter.updateLab', {
      projectId: projects.b.id,
      id: labB.id,
      description: 'Reviewed on installation B',
      tags: ['release', 'reviewed'],
    });
    await eventually(
      'A sees B Knowledge metadata',
      () =>
        rpc('a', 'knowledgeLabsRouter.queryLabById', {
          projectId: projects.a.id,
          id: labA.id,
        }),
      (lab) => lab.description === 'Reviewed on installation B',
    );
  });
  await scenario('Knowledge agent bindings resolve local IDs and preserve private default bindings', async () => {
    const defaultA = (await labs('a')).find((lab) => lab.isDefault);
    const defaultB = (await labs('b')).find((lab) => lab.isDefault);
    const agentA = await mutate('a', 'agentRouter.createAgent', {
      name: 'Shared Knowledge Reader',
      description: 'Bound to portable and private Knowledge',
      scopeType: 'project',
      scopeProjectId: projects.a.id,
      knowledgeLabIds: [labA.id, defaultA.id],
      injectKnowledgeContext: true,
    });
    const agentB = (
      await eventually(
        'B resolves Knowledge binding to its own imported lab',
        () => rpc('b', 'agentRouter.queryAgentsByProject', { projectId: projects.b.id }),
        (agents) => agents.some((agent) => agent.name === agentA.name && agent.knowledgeLabIds.includes(labB.id)),
      )
    ).find((agent) => agent.name === agentA.name);
    deepStrictEqual(agentB.knowledgeLabIds, [labB.id]);
    equal(agentB.injectKnowledgeContext, true);
    await mutate('b', 'agentRouter.updateAgent', {
      id: agentB.id,
      knowledgeLabIds: [labB.id, defaultB.id],
      injectKnowledgeContext: false,
      description: 'B reviewed Knowledge bindings',
    });
    const updated = await eventually(
      'A retains its own default lab after B changes agent config',
      () => rpc('a', 'agentRouter.queryAgentById', { id: agentA.id }),
      (agent) => agent.description === 'B reviewed Knowledge bindings' && !agent.injectKnowledgeContext,
    );
    deepStrictEqual(updated.knowledgeLabIds.toSorted(), [labA.id, defaultA.id].toSorted());
    equal(updated.knowledgeLabIds.includes(defaultB.id), false);
  });
  await scenario('Knowledge reverse publication and source removal retain deterministic references', async () => {
    const reverse = await mutate('b', 'knowledgeLabsRouter.addSource', {
      projectId: projects.b.id,
      labId: labB.id,
      name: 'B rollout policy',
      sourceType: 'text',
      content: 'Rollback verification uses REVERSE_KNOWLEDGE_8304.',
    });
    await mutate('b', 'knowledgeLabsRouter.processSource', {
      projectId: projects.b.id,
      id: reverse.id,
    });
    await eventually(
      'A finds B source',
      () =>
        rpc('a', 'knowledgeLabsRouter.searchKnowledge', {
          projectId: projects.a.id,
          labId: labA.id,
          query: 'REVERSE_KNOWLEDGE_8304',
        }),
      (value) => JSON.stringify(value).includes('REVERSE_KNOWLEDGE_8304'),
    );
    await mutate('b', 'knowledgeLabsRouter.removeSource', {
      projectId: projects.b.id,
      id: sourceB.id,
    });
    await eventually(
      'A observes disabled source',
      () =>
        rpc('a', 'knowledgeLabsRouter.querySources', {
          projectId: projects.a.id,
          labId: labA.id,
        }),
      (items) => items.find((item) => item.id === sourceA.id)?.status === 'disabled',
    );
    const search = await rpc('a', 'knowledgeLabsRouter.searchKnowledge', {
      projectId: projects.a.id,
      labId: labA.id,
      query: 'COBALT_SHARING_6931',
    });
    equal(JSON.stringify(search).includes('COBALT_SHARING_6931'), false);
  });

  await scenario('marketplace installation receipts and downloaded Skills stay private; project clones share', async () => {
    const name = 'Marketplace sharing fixture';
    const catalogId = 'sharing-fixture-skill';
    const install = (version, content, digestOverride) => {
      const files = [{ path: 'SKILL.md', content }];
      const digest = digestOverride ?? createHash('sha256').update(JSON.stringify(files)).digest('hex');
      return mutate('a', 'skillRouter.saveRemoteSkill', {
        name,
        description: 'External package fixture installed through the marketplace product path',
        files,
        source: { catalogId, version, digest },
      });
    };
    const first = await install('1.0.0', '# Package\nMarketplace first version.');
    const receipt = (await rpc('a', 'marketplaceCatalogRouter.listMarketplaceInstallations')).find((item) => item.catalogId === catalogId);
    equal(receipt.version, '1.0.0');
    equal(
      (await rpc('b', 'marketplaceCatalogRouter.listMarketplaceInstallations')).some((item) => item.catalogId === catalogId),
      false,
    );
    equal(
      (await rpc('b', 'skillRouter.querySkills')).some((item) => item.name === name),
      false,
    );
    const catalog = await rpc('a', 'skillRouter.searchSkillCatalog', {
      query: name,
      sources: ['installed'],
      limit: 20,
    });
    ok(catalog.some((item) => item.name === name));
    await rejects(install('1.0.0', '# Tampered\nChanged under the same published version.'), /digest/i);
    const updated = await install('1.1.0', '# Package\nMarketplace second version.');
    equal(updated.skillId, first.skillId);
    const clone = await mutate('a', 'skillRouter.cloneSkillToProject', {
      sourceSkillId: first.skillId,
      targetProjectId: projects.a.id,
      requestedName: 'Shared marketplace project copy',
    });
    const remoteClone = (
      await eventually(
        'B receives project clone',
        () => skills('b'),
        (items) => items.some((item) => item.name === clone.name),
      )
    ).find((item) => item.name === clone.name);
    ok(
      (
        await rpc('b', 'skillRouter.querySkillFiles', {
          skillId: remoteClone.id,
        })
      ).some((file) => file.content.includes('second version')),
    );
    await mutate('a', 'skillRouter.deleteSkillFile', { id: first.skillId });
    equal(await rpc('a', 'skillRouter.querySkillById', { id: first.skillId }), null);
    ok((await skills('b')).some((item) => item.name === clone.name));
  });

  await scenario('marketplace agents and agencies share project definitions, local dependencies and version updates', async () => {
    const agentName = 'Marketplace project calculator';
    const agencyName = 'Marketplace project workflow';
    const packageBase = { manifestVersion: '1.0', semver: '1.0.0', exportedAt: '2026-09-19T00:00:00.000Z', skills: [], commands: [] };
    const definition = {
      name: agentName,
      description: 'Installed project agent',
      systemPrompt: 'Calculate using project evidence.',
      temperature: 0.4,
      topP: 0.9,
      presencePenalty: null,
      frequencyPenalty: 0,
      modelRef: null,
      toolRefs: ['calculate'],
      skillRefs: [],
    };
    const agentPackage = { ...packageBase, type: 'agent', entrypoint: { kind: 'agent', name: agentName }, agent: definition, agents: [] };
    const install = (packageJson, catalogId, version) =>
      mutate('a', 'agencyRouter.importMarketplacePackage', {
        projectId: projects.a.id,
        packageJson,
        source: { catalog: 'public', catalogId, version, digest: createHash('sha256').update(JSON.stringify(packageJson)).digest('hex') },
      });
    const listAgents = (instance) => rpc(instance, 'agentRouter.queryAgentsByProject', { projectId: projects[instance].id });
    await rejects(
      install(
        {
          ...agentPackage,
          entrypoint: { kind: 'agent', name: 'Rejected missing dependency' },
          agent: { ...definition, name: 'Rejected missing dependency', toolRefs: ['nonexistent-sharing-tool'] },
        },
        'sharing-missing-dependency',
        '1.0.0',
      ),
      /not found|not installed|unresolved|missing|não encontrad/i,
    );
    equal(
      (await listAgents('a')).some((agent) => agent.name === 'Rejected missing dependency'),
      false,
      'dependency preflight must not partially install',
    );
    const installed = await install(agentPackage, 'sharing-marketplace-agent', '1.0.0');
    const remoteAgent = (
      await eventually(
        'B sees installed marketplace agent',
        () => listAgents('b'),
        (agents) => agents.some((agent) => agent.name === agentName),
      )
    ).find((agent) => agent.name === agentName);
    const calculateB = (await rpc('b', 'toolRouter.queryTools')).find((tool) => tool.name === 'calculate');
    ok(
      remoteAgent.toolCallPermissions.some((permission) => permission.toolId === calculateB.id),
      'dependencies resolve to B local tools',
    );
    const updatedPackage = { ...agentPackage, semver: '1.1.0', agent: { ...definition, systemPrompt: 'Updated marketplace calculation policy.' } };
    await rejects(install(updatedPackage, 'sharing-marketplace-agent', '1.0.0'), /changed content|new version/i);
    equal((await install(updatedPackage, 'sharing-marketplace-agent', '1.1.0')).agentId, installed.agentId);
    await eventually(
      'B sees marketplace agent upgrade',
      () => rpc('b', 'agentRouter.queryAgentById', { id: remoteAgent.id }),
      (agent) => agent.systemPrompt === updatedPackage.agent.systemPrompt,
    );
    equal((await listAgents('b')).filter((agent) => agent.name === agentName).length, 1);
    const agencyPackage = {
      ...packageBase,
      type: 'agency',
      entrypoint: { kind: 'agency', name: agencyName },
      agency: {
        name: agencyName,
        description: 'Installed workflow',
        outputFormat: 'md',
        entryStepRef: 'Calculate',
        steps: [{ name: 'Calculate', agentRef: agentName, nextStepRefs: [] }],
      },
      agents: [updatedPackage.agent],
    };
    const installedAgency = await install(agencyPackage, 'sharing-marketplace-agency', '1.0.0');
    // Packages own their bundled agents. The agency installer deliberately
    // preserves an unrelated installation with the same agent name.
    const ownedAgentA = await rpc('a', 'agentRouter.queryAgentById', { id: installedAgency.agentIds[0] });
    notEqual(ownedAgentA.id, installed.agentId);
    const ownedAgentB = (
      await eventually(
        'B receives the agency package-owned agent',
        () => listAgents('b'),
        (agents) => agents.some((agent) => agent.name === ownedAgentA.name),
      )
    ).find((agent) => agent.name === ownedAgentA.name);
    notEqual(ownedAgentB.id, remoteAgent.id);
    equal(ownedAgentB.systemPrompt, ownedAgentA.systemPrompt);
    const remoteAgency = (
      await eventually(
        'B sees installed marketplace agency',
        () => rpc('b', 'agencyRouter.queryAgenciesByProject', { projectId: projects.b.id }),
        (agencies) => agencies.some((agency) => agency.name === agencyName),
      )
    ).find((agency) => agency.name === agencyName);
    const remoteSteps = await eventually(
      'B resolves installed agency graph',
      () => rpc('b', 'stepRouter.queryStepsByAgency', remoteAgency.id),
      (steps) => steps.some((step) => step.name === 'Calculate' && step.agentId === ownedAgentB.id),
    );
    equal(remoteSteps.filter((step) => step.name === 'Calculate').length, 1);
    const nextAgency = {
      ...agencyPackage,
      semver: '1.1.0',
      agency: {
        ...agencyPackage.agency,
        description: 'Updated installed workflow',
        steps: [
          { name: 'Calculate', agentRef: agentName, nextStepRefs: ['Review'] },
          { name: 'Review', agentRef: agentName, nextStepRefs: [] },
        ],
      },
    };
    equal((await install(nextAgency, 'sharing-marketplace-agency', '1.1.0')).agencyId, installedAgency.agencyId);
    const upgradedSteps = await eventually(
      'B sees marketplace graph upgrade',
      () => rpc('b', 'stepRouter.queryStepsByAgency', remoteAgency.id),
      (steps) => steps.length === 4 && steps.some((step) => step.name === 'Review'),
    );
    ok(upgradedSteps.every((step) => !step.agentId || step.agentId === ownedAgentB.id));
    const receiptsA = await rpc('a', 'marketplaceCatalogRouter.listMarketplaceInstallations');
    const receiptsB = await rpc('b', 'marketplaceCatalogRouter.listMarketplaceInstallations');
    for (const catalogId of ['sharing-marketplace-agent', 'sharing-marketplace-agency']) {
      equal(receiptsA.find((item) => item.catalogId === catalogId).version, '1.1.0');
      equal(
        receiptsB.some((item) => item.catalogId === catalogId),
        false,
      );
    }
  });

  const memoryTarget = (instance, scopeType = 'project') => ({
    backend: 'operational',
    scopeType,
    ...(scopeType === 'project' ? { projectId: projects[instance].id } : {}),
  });
  const memory = (instance, operation, args, scopeType = 'project') =>
    mutate(instance, 'memoryRouter.executeRuntimeOperation', {
      ...memoryTarget(instance, scopeType),
      operation,
      arguments: args,
    });
  await scenario('real ai-memory bridge supports A to B and B to A without restarting Lilka', async () => {
    for (const instance of ['a', 'b'])
      await mutate(instance, 'memoryRouter.installRuntime', {
        backend: 'operational',
      });
    await memory('a', 'memory_write_page', {
      path: 'notes/team-release.md',
      body: '# Team release\nMEMORY_SHARED_FIRST_3049',
      tags: ['release'],
      pinned: true,
    });
    await mutate('a', 'memoryRouter.exportProjectMemory', {
      projectId: projects.a.id,
    });
    await mutate('b', 'memoryRouter.importProjectMemory', {
      projectId: projects.b.id,
    });
    ok(
      JSON.stringify(
        await memory('b', 'memory_read_page', {
          path: 'notes/team-release.md',
        }),
      ).includes('MEMORY_SHARED_FIRST_3049'),
    );
    await memory('b', 'memory_write_page', {
      path: 'notes/team-release.md',
      body: '# Team release\nMEMORY_SHARED_SECOND_6821',
      tags: ['release'],
      pinned: true,
    });
    await mutate('b', 'memoryRouter.exportProjectMemory', {
      projectId: projects.b.id,
    });
    await mutate('a', 'memoryRouter.importProjectMemory', {
      projectId: projects.a.id,
    });
    const read = JSON.stringify(
      await memory('a', 'memory_read_page', {
        path: 'notes/team-release.md',
      }),
    );
    ok(read.includes('MEMORY_SHARED_SECOND_6821'));
    equal(read.includes('MEMORY_SHARED_FIRST_3049'), false);
    const status = await rpc('b', 'memoryRouter.queryRuntimeStatus', memoryTarget('b'));
    equal(status.portableWikiMode, 'stopped-store-bridge');
    equal(status.wikiRoot, '/workspace/.agents/memories');
    ok(status.dataDir.startsWith('/home/lilka/.lilka/'));
  });
  await scenario('private user memory stays isolated and project deletion propagates through the bridge', async () => {
    for (const instance of ['a', 'b']) {
      await memory(
        instance,
        'memory_write_page',
        {
          path: 'notes/private.md',
          body: `# Private\nPRIVATE_MEMORY_${instance.toUpperCase()}_4371`,
        },
        'user',
      );
    }
    for (const instance of ['a', 'b']) {
      const content = JSON.stringify(await memory(instance, 'memory_read_page', { path: 'notes/private.md' }, 'user'));
      ok(content.includes(`PRIVATE_MEMORY_${instance.toUpperCase()}_4371`));
      equal(content.includes(`PRIVATE_MEMORY_${instance === 'a' ? 'B' : 'A'}_4371`), false);
    }
    await memory('a', 'memory_delete_page', {
      path: 'notes/team-release.md',
    });
    await mutate('a', 'memoryRouter.exportProjectMemory', {
      projectId: projects.a.id,
    });
    await mutate('b', 'memoryRouter.importProjectMemory', {
      projectId: projects.b.id,
    });
    await rejects(memory('b', 'memory_read_page', { path: 'notes/team-release.md' }));
  });
  await scenario('concurrent memory exports reject divergent pages and preserve both local values', async () => {
    await Promise.all(
      ['a', 'b'].map((instance) =>
        memory(instance, 'memory_write_page', { path: 'notes/concurrent.md', body: `# Concurrent\nCONCURRENT_MEMORY_${instance.toUpperCase()}_9302` }),
      ),
    );
    const exports = await Promise.allSettled(
      ['a', 'b'].map((instance) => mutate(instance, 'memoryRouter.exportProjectMemory', { projectId: projects[instance].id })),
    );
    equal(exports.filter((result) => result.status === 'fulfilled').length, 1);
    const conflicts = exports.filter((result) => result.status === 'rejected');
    equal(conflicts.length, 1);
    ok(String(conflicts[0].reason).includes('Memory sharing conflict requires review'));
    for (const instance of ['a', 'b'])
      ok(
        JSON.stringify(await memory(instance, 'memory_read_page', { path: 'notes/concurrent.md' })).includes(
          `CONCURRENT_MEMORY_${instance.toUpperCase()}_9302`,
        ),
      );
  });
}
