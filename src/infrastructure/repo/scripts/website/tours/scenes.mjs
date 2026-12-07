import { sleep } from './lib/stage.mjs';

async function showLoadedSkills(stage) {
  const { page } = stage;
  const skills = page.getByRole('button', { name: /Expand section Skills/ }).first();
  if (await skills.count()) await stage.click(skills, { after: 900 });
  const skillItem = page.getByText('api-review-checklist').first();
  if (await skillItem.count()) await stage.hover(skillItem, { duration: 600, rest: 900 });
}

async function showTransparency(stage, ids) {
  await showLoadedSkills(stage);
  const { page } = stage;
  await stage.goto(`/projects/${ids.projectId}/work?conversation=${ids.conversationId}`, { settle: 1200 });
  const trail = page.locator('[data-tool-call-id]').first();
  if (!(await trail.count())) return;
  await stage.scroll(-1_000_000, { duration: 1100, within: trail });
  await sleep(500);
  await stage.scroll(380, { duration: 1300, within: trail });
  const readRange = page.locator('[data-tool-call-id]', { hasText: 'file_read_range' }).first();
  if (await readRange.count()) {
    await stage.click(readRange, { duration: 650, offset: { x: 0.3, y: 0.3 }, after: 1500 });
    await stage.scroll(240, { duration: 1100, within: readRange });
  }
  await sleep(1300);
}

async function showContextHighlights(stage) {
  const { page } = stage;
  const file = page.getByText('rounding.md', { exact: true }).first();
  if (await file.count()) await stage.hover(file, { duration: 700, rest: 900 });
  const reasoning = page.getByText('Reasoning', { exact: true }).first();
  if (await reasoning.count()) await stage.click(reasoning, { duration: 550, after: 1400 });
}

async function showRecordedContext(stage) {
  await showContextHighlights(stage);
  const { page } = stage;
  const trail = page.locator('[data-tool-call-id]').first();
  if (await trail.count()) {
    await stage.scroll(420, { duration: 1400, within: trail });
    await sleep(400);
    await stage.scroll(1_000_000, { duration: 2400, within: trail });
  }
  const evidence = page.getByText('Evidence', { exact: true }).last();
  if (await evidence.count()) await stage.hover(evidence, { duration: 700, rest: 1600 });
  await sleep(600);
}

/**
 * Each scene drives the real Lilka UI against the seeded demo instance. A scene is 10–15 s, shows
 * exactly what the landing section claims, and never mutates the demo data.
 *
 * `entry` is painted before the screencast starts; `run` then performs the interactions.
 * `ids` comes from the demo seed (src/infrastructure/repo/scripts/website/demo/seed.mjs).
 */
export const scenes = {
  /** Section "Inspect": what is loaded for an agent, then what actually got called in a run. */
  transparency: {
    entry: (ids) => `/projects/${ids.projectId}/harness/workshop/agents/${ids.agentIds.reviewer}/capabilities`,
    storage: {},
    poster: 10,
    run: showTransparency,
  },

  /** Section "Teach by doing": the conversation is the record — attachment, reasoning, evidence. */
  context: {
    entry: (ids) => `/projects/${ids.projectId}/work?conversation=${ids.conversationId}`,
    storage: {},
    poster: 9,
    async prepare(stage) {
      const trail = stage.page.locator('[data-tool-call-id]').first();
      if (await trail.count()) await stage.scrollToTop({ within: trail });
      await sleep(400);
    },
    run: showRecordedContext,
  },

  /** Section "Agencies": the process is explicit — steps, owners, a review gate that can send work back. */
  agencies: {
    entry: (ids) => `/projects/${ids.projectId}/harness/workshop/agencies/${ids.agencyId}/flow`,
    storage: { 'lilka:workshopExplorerHidden': 'true' },
    poster: 8,
    async run(stage) {
      const { page } = stage;
      const canvas = page.getByRole('application');
      const box = await canvas.boundingBox();
      await stage.moveTo(box.x + box.width * 0.6, box.y + box.height * 0.75, { duration: 700 });
      // Bring Review to the centre so its inline editor has room to open.
      await stage.drag(-Math.round(box.width * 0.62), 0, { duration: 1500 });
      await sleep(600);
      await stage.click(page.getByText('Review', { exact: true }).first(), { duration: 700, after: 1500 });
      const retries = page.getByText(/retries/i).first();
      if (await retries.count()) await stage.hover(retries, { duration: 700, rest: 1200 });
      await sleep(1200);
    },
  },

  /** Section "Permissions": the Commit Agent can commit, cannot delete — per tool, per agent. */
  permissions: {
    entry: (ids) => `/projects/${ids.projectId}/harness/workshop/agents/${ids.agentIds.commit}/capabilities`,
    storage: {},
    poster: 7,
    async run(stage) {
      const { page } = stage;
      await stage.click(page.getByRole('button', { name: 'Expand section Tools' }), { after: 800 });
      await stage.click(page.getByRole('button', { name: /^git\b/ }).first(), { duration: 750, offset: { x: 0.2, y: 0.5 }, after: 900 });
      await stage.hover(page.getByRole('switch', { name: /git_commit/ }).first(), { duration: 750, rest: 1000 });
      await stage.hover(page.getByRole('switch', { name: /git_push/ }).first(), { duration: 550, rest: 800 });
      await stage.click(page.getByRole('button', { name: /^filesystem\b/ }).first(), { duration: 750, offset: { x: 0.2, y: 0.5 }, after: 900 });
      await stage.hover(page.getByRole('switch', { name: /file_delete/ }).first(), { duration: 750, rest: 1600 });
    },
  },
};
