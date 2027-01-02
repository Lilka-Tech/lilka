import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { DotAgentsTriggerPackLoaderService } from '@/server/lilka/triggers/application/services/dotagents-trigger-pack-loader.service';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const dirs: string[] = [];

afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function makeTempRoots() {
  const base = await mkdtemp(join(tmpdir(), 'lilka-trigpack-'));
  const userAgentsRoot = join(base, 'user-agents');
  const projectAgentsRoot = join(base, 'project-agents');
  await mkdir(join(userAgentsRoot, 'triggers'), { recursive: true });
  await mkdir(join(projectAgentsRoot, 'triggers'), { recursive: true });
  dirs.push(base);
  return { base, userAgentsRoot, projectAgentsRoot };
}

describe('DotAgentsTriggerPackLoaderService', () => {
  it('loads user and project packs, applies project override, and coexists with standalone triggers', async () => {
    const { userAgentsRoot, projectAgentsRoot } = await makeTempRoots();
    const loader = new DotAgentsTriggerPackLoaderService();

    // Standalone trigger directly in .agents/triggers/<slug>.md
    await writeFile(
      join(projectAgentsRoot, 'triggers', 'standalone-daily.md'),
      `---\nid: standalone-daily\nname: Standalone Daily\ntype: cron\nactive: true\ncron: "0 9 * * *"\n---\n`,
      'utf8',
    );

    await loader.createTriggerPack({
      scope: 'user',
      packSlug: 'team-evals',
      name: 'User Team Evals',
      description: 'Global pack',
      userAgentsRoot,
    });
    await loader.savePackTrigger({
      scope: 'user',
      packSlug: 'team-evals',
      triggerSlug: 'nightly',
      name: 'User Nightly',
      type: TriggerType.CRON,
      cronExpression: '0 2 * * *',
      targetKind: 'eval',
      evalAction: 'run_regression_suites',
      userAgentsRoot,
    });

    await loader.createTriggerPack({
      scope: 'project',
      packSlug: 'team-evals',
      name: 'Project Team Evals',
      description: 'Project override',
      projectAgentsRoot,
    });
    await loader.savePackTrigger({
      scope: 'project',
      packSlug: 'team-evals',
      triggerSlug: 'nightly',
      name: 'Project Nightly',
      type: TriggerType.CRON,
      cronExpression: '0 4 * * *',
      targetKind: 'eval',
      evalAction: 'run_regression_suites',
      projectAgentsRoot,
    });

    const listed = await loader.listTriggerPacks({ userAgentsRoot, projectAgentsRoot });
    expect(listed).toHaveLength(2);
    expect(listed.find((p) => p.scope === 'user')?.overriddenByProject).toBe(true);
    expect(listed.find((p) => p.scope === 'project')?.overridesGlobal).toBe(true);

    const effective = await loader.resolveEffectivePacks({ userAgentsRoot, projectAgentsRoot });
    expect(effective).toHaveLength(1);
    expect(effective[0]?.name).toBe('Project Team Evals');
    expect(effective[0]?.triggers[0]?.cronExpression).toBe('0 4 * * *');

    // PortableConfigurationImportService sees only standalone trigger, never pack files
    const importer = new PortableConfigurationImportService(new PortableFilesystem());
    const imports = await importer.inspect(projectAgentsRoot);
    const triggerImports = imports.filter((item) => item.kind === 'trigger');
    expect(triggerImports.map((item) => item.slug)).toEqual(['standalone-daily']);
  });

  it('installs official lilka-evals pack with 4 triggers, toggles and deletes cleanly', async () => {
    const { userAgentsRoot, projectAgentsRoot } = await makeTempRoots();
    const loader = new DotAgentsTriggerPackLoaderService();

    const officialBefore = await loader.listOfficialTriggerPacks({ userAgentsRoot, projectAgentsRoot });
    expect(officialBefore[0]?.slug).toBe('lilka-evals');
    expect(officialBefore[0]?.installedInProject).toBe(false);

    const installed = await loader.installOfficialTriggerPack({
      packSlug: 'lilka-evals',
      scope: 'project',
      projectAgentsRoot,
      userAgentsRoot,
    });
    expect(installed.triggers.map((t) => t.slug).sort()).toEqual(['idle-signal-consolidation', 'nightly-regression', 'on-harness-change', 'post-line-audit']);
    expect(existsSync(join(projectAgentsRoot, 'triggers', 'lilka-evals', 'pack.yaml'))).toBe(true);
    expect(await readFile(join(projectAgentsRoot, 'triggers', 'lilka-evals', 'on-harness-change.md'), 'utf8')).toContain('target_kind: eval');

    const toggled = await loader.togglePackTrigger({
      scope: 'project',
      packSlug: 'lilka-evals',
      triggerSlug: 'nightly-regression',
      active: false,
      projectAgentsRoot,
      userAgentsRoot,
    });
    expect(toggled.active).toBe(false);

    const officialAfter = await loader.listOfficialTriggerPacks({ userAgentsRoot, projectAgentsRoot });
    expect(officialAfter[0]?.installedInProject).toBe(true);

    await loader.deleteTriggerPack({ scope: 'project', packSlug: 'lilka-evals', projectAgentsRoot, userAgentsRoot });
    expect(existsSync(join(projectAgentsRoot, 'triggers', 'lilka-evals'))).toBe(false);
  });
});
