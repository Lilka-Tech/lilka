import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '../agency-fixture';

test('created and imported project agents enter the Work picker without document reload or agency creation', async ({ page, agencyApi }, testInfo) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(15_000);
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-agent-picker-ui-')));
  const server = readFileSync(resolve('test/e2e/lilka/agency/.server-url'), 'utf8').trim();
  const mutate = async (name: string, input: unknown) => {
    const response = await fetch(`${server}/trpc/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
    const body = await response.json();
    expect(response.ok, JSON.stringify(body)).toBe(true);
    return body.result.data;
  };
  const query = async (name: string, input: unknown) =>
    (await (await fetch(`${server}/trpc/${name}?input=${encodeURIComponent(JSON.stringify(input))}`)).json()).result.data;
  try {
    // Provider/model availability is a fixture prerequisite; no agency is created by the UI journeys.
    await agencyApi.seed({ agencyName: 'Picker provider prerequisites', agents: [], steps: [] });
    mkdirSync(join(root, 'a'));
    mkdirSync(join(root, 'b'));
    const a = await mutate('projectRouter.createProject', { name: 'Picker project A', localFolderPath: join(root, 'a') });
    const b = await mutate('projectRouter.createProject', { name: 'Picker project B', localFolderPath: join(root, 'b') });
    await page.goto(`/projects/${a.id}/work`);
    await page.evaluate(() => {
      (window as unknown as { qaDocument: string }).qaDocument = 'project-A-no-reload';
    });
    await page.evaluate((path) => {
      history.pushState({}, '', path);
      dispatchEvent(new PopStateEvent('popstate'));
    }, `/projects/${a.id}/harness/workshop/agents`);
    await page.getByRole('button', { name: 'Create Agent', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New agent', exact: true });
    await dialog.getByPlaceholder(/technical.writer/i).fill('Fresh picker QA');
    await dialog.getByRole('combobox', { name: 'Initial backend (optional)', exact: true }).selectOption('model');
    await dialog.getByRole('combobox', { name: 'Select a model', exact: true }).selectOption({ label: 'e2e-model' });
    await dialog.getByRole('button', { name: 'Create agent', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await page.evaluate((path) => {
      history.pushState({}, '', path);
      dispatchEvent(new PopStateEvent('popstate'));
    }, `/projects/${a.id}/work`);
    const picker = page.getByRole('combobox', { name: /^Agent:/ });
    await expect(picker.getByRole('option', { name: 'Fresh picker QA', exact: true })).toHaveCount(1);
    await picker.selectOption({ label: 'Fresh picker QA' });
    const createdId = await picker.inputValue();
    expect(await page.evaluate(() => (window as unknown as { qaDocument: string }).qaDocument)).toBe('project-A-no-reload');
    const detailA = await query('projectRouter.queryProjectById', { id: a.id });
    expect(detailA.linkedAgentIds.includes(createdId)).toBe(true);
    expect(detailA.linkedAgencyIds).toHaveLength(0);
    await page.goto(`/projects/${b.id}/work`);
    await page.evaluate(() => {
      (window as unknown as { qaDocument: string }).qaDocument = 'project-B-no-reload';
    });
    await page.evaluate((path) => {
      history.pushState({}, '', path);
      dispatchEvent(new PopStateEvent('popstate'));
    }, `/projects/${b.id}/harness/workshop/agents`);
    await page.getByRole('button', { name: 'Import agent', exact: true }).click();
    const imports = page.getByRole('dialog', { name: 'Import agent', exact: true });
    await imports.getByRole('button').filter({ hasText: 'Fresh picker QA' }).click();
    await imports.getByRole('button', { name: 'Import copy', exact: true }).click();
    await expect(imports).toHaveCount(0);
    await page.evaluate((path) => {
      history.pushState({}, '', path);
      dispatchEvent(new PopStateEvent('popstate'));
    }, `/projects/${b.id}/work`);
    const importedPicker = page.getByRole('combobox', { name: /^Agent:/ });
    await expect(importedPicker.getByRole('option', { name: /Fresh picker QA/ })).toHaveCount(1);
    const copiedOption = importedPicker.getByRole('option', { name: /Fresh picker QA/ });
    const copiedId = await copiedOption.getAttribute('value');
    await importedPicker.selectOption(copiedId!);
    expect(copiedId).not.toBe(createdId);
    expect(await page.evaluate(() => (window as unknown as { qaDocument: string }).qaDocument)).toBe('project-B-no-reload');
    const detailB = await query('projectRouter.queryProjectById', { id: b.id });
    expect(detailB.linkedAgentIds.includes(copiedId)).toBe(true);
    expect(detailB.linkedAgentIds.includes(createdId)).toBe(false);
    expect(detailB.linkedAgencyIds).toHaveLength(0);
    await page.screenshot({ path: testInfo.outputPath('imported-agent-picker.png') });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
