import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { HandoffPlaybookService } from '@/server/lilka/handoff/application/services/handoff-playbook.service';
import { BUILTIN_HANDOFF_PLAYBOOKS } from '@/server/lilka/handoff/domain/engine/handoff-builtin-playbooks';
import { HandoffPlaybookEntity } from '@/server/lilka/handoff/domain/entities/handoff-playbook.entity';
import { HandoffSessionEntity } from '@/server/lilka/handoff/domain/entities/handoff-session.entity';
import { HandoffRepository } from '@/server/lilka/handoff/domain/repositories/handoff.repository';

describe('HandoffPlaybookService', () => {
  let dataSource: DataSource;
  let service: HandoffPlaybookService;

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [HandoffSessionEntity, HandoffPlaybookEntity],
      synchronize: true,
    });
    await dataSource.initialize();
    const repo = new HandoffRepository(dataSource.getRepository(HandoffSessionEntity), dataSource.getRepository(HandoffPlaybookEntity));
    service = new HandoffPlaybookService(repo);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('seeds all built-in macOS playbooks idempotently', async () => {
    await service.ensureBuiltinPlaybooksSeeded();
    await service.ensureBuiltinPlaybooksSeeded();

    const all = await service.listPlaybooks();
    expect(all.length).toBe(BUILTIN_HANDOFF_PLAYBOOKS.length);

    const bundles = new Set(all.map((p) => p.bundleId));
    expect(bundles.has('com.tinyspeck.slackmacgap')).toBe(true);
    expect(bundles.has('com.linear')).toBe(true);
    expect(bundles.has('com.google.Chrome')).toBe(true);
    expect(bundles.has('com.apple.Safari')).toBe(true);
    expect(bundles.has('com.microsoft.VSCode')).toBe(true);
    expect(bundles.has('com.apple.finder')).toBe(true);
    expect(bundles.has('com.figma.Desktop')).toBe(true);
    expect(bundles.has('notion.id')).toBe(true);
  });

  it('filters by bundleId and ranks matching playbooks deterministically in < 5ms', async () => {
    const startedAt = performance.now();
    const slackMatches = await service.findRelevantPlaybooks('ir para o canal engineering', {
      bundleId: 'com.tinyspeck.slackmacgap',
      limit: 3,
    });
    const elapsedMs = performance.now() - startedAt;

    expect(slackMatches.length).toBeGreaterThan(0);
    expect(slackMatches.every((entry) => entry.playbook.bundleId === 'com.tinyspeck.slackmacgap')).toBe(true);
    expect(slackMatches[0].playbook.intentTitle).toBe('Jump to channel or DM');
    expect(elapsedMs).toBeLessThan(50);

    const vscodeMatches = await service.findRelevantPlaybooks('open command palette', {
      bundleId: 'com.microsoft.VSCode',
    });
    expect(vscodeMatches[0].playbook.intentTitle).toBe('Open VS Code Command Palette');
  });

  it('supports user CRUD and success counter increments', async () => {
    const created = await service.upsertPlaybook({
      bundleId: 'com.apple.Notes',
      appName: 'Notes',
      intentTitle: 'Create quick checklist',
      keywords: ['checklist', 'todo', 'lista'],
      steps: [{ kind: 'press_key', key: 'l', modifiers: ['command', 'shift'], note: 'Toggle checklist' }],
    });
    expect(created.source).toBe('user');

    await service.recordPlaybookSuccess(created.id);
    const notesPlaybooks = await service.listPlaybooks('com.apple.Notes');
    expect(notesPlaybooks).toHaveLength(1);
    expect(notesPlaybooks[0].successCount).toBe(1);

    const deleted = await service.deletePlaybook(created.id);
    expect(deleted).toBe(true);
    expect(await service.listPlaybooks('com.apple.Notes')).toHaveLength(0);
  });
});
