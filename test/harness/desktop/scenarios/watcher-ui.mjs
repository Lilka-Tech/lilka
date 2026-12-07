import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { createIgnoredTree } from '../fixtures/ignored-tree/index.mjs';
import { until } from './local-campaign-utils.mjs';

/** Packaged file-explorer behavior; OS stream counts have separate native fixtures. */
export async function verifyWatcherUi(context, { qualityFixtureScope, modelFixture }) {
  const { page, environment, signal } = context;
  if (!qualityFixtureScope?.workspace || !qualityFixtureScope.projectId) throw Error('WATCHER_UI_SCOPE_REQUIRED');
  const report = {
    scenario: 'N01-watcher-ui',
    status: 'running',
    kernelCpuMeasured: false,
    appNativeStreamCounters: 'not exposed in this UI lane; separate real native fixtures',
    profiles: [],
  };
  const save = () => writeFile(path.join(environment.paths.artifacts, 'watcher-ui.json'), JSON.stringify(report, null, 2));
  try {
    for (const count of [10000, 100000]) {
      let scope = qualityFixtureScope;
      if (count === 100000) {
        const workspace = path.join(environment.paths.workspaces, 'watcher-ui-100k');
        await mkdir(workspace);
        const seeded = await seedQualitySmoke({ client: context.client, workspace, modelFixture });
        scope = { workspace, projectId: seeded.projectId };
        await page.evaluate((route) => {
          location.hash = route;
        }, `#/projects/${seeded.projectId}/work?conversation=${seeded.http.conversationId}`);
        await page.getByRole('textbox', { name: /^(Message|Mensagem)$/i }).waitFor({ state: 'visible', timeout: 20000 });
      }
      const fixture = await createIgnoredTree({ workspace: scope.workspace, ownedWorkspaces: environment.paths.workspaces, count, signal });
      await page.locator('.lk-work-aux-segment[data-view="files"] button').first().click();
      const file = path.join(scope.workspace, 'watcher-visible-created.txt');
      const renamed = path.join(scope.workspace, 'watcher-visible-renamed.txt');
      const visible = (name) => page.getByRole('button', { name: new RegExp(name.replaceAll('.', '\\.')) }).first();
      await writeFile(file, 'watcher-visible-golden\n', { flag: 'wx' });
      await visible('watcher-visible-created.txt').waitFor({ state: 'visible', timeout: 20000 });
      await rename(file, renamed);
      await visible('watcher-visible-renamed.txt').waitFor({ state: 'visible', timeout: 20000 });
      await until(async () => {
        if (await visible('watcher-visible-created.txt').count()) throw Error('WATCHER_OLD_NAME_RETAINED');
        return true;
      }, signal);
      const domBefore = await page.locator('button').count();
      if (domBefore > 1000) throw Error('WATCHER_UI_UNBOUNDED_DOM');
      await writeFile(path.join(fixture.root, 'fixture-bucket-0000', 'ignored-000000.txt'), 'ignored-change-stimulus\n');
      // Positive barrier after ignored churn: public tree must still process a real change.
      await writeFile(path.join(scope.workspace, 'watcher-after-ignored.txt'), 'barrier\n', { flag: 'wx' });
      await visible('watcher-after-ignored.txt').waitFor({ state: 'visible', timeout: 20000 });
      if (await page.getByRole('button', { name: /ignored-\d{6}\.txt/ }).count()) throw Error('IGNORED_LEAF_RENDERED_WITHOUT_EXPANSION');
      await unlink(renamed);
      await until(async () => {
        if (await visible('watcher-visible-renamed.txt').count()) throw Error('WATCHER_DELETE_NOT_REFLECTED');
        return true;
      }, signal);
      report.profiles.push({
        ...fixture,
        uiCreateRenameDelete: true,
        afterIgnoredChurnStillResponsive: true,
        totalButtons: await page.locator('button').count(),
      });
    }
    report.status = 'passed';
    report.acceptanceScope = 'private-10k-and-100k-ignored-files-real-explorer-create-rename-delete';
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = error.message;
    await save();
    throw error;
  }
}
