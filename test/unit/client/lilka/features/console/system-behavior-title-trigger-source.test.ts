import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { t } from '@/client/lilka/i18n';

describe('Conversation Titler Intelligence configuration', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/client/lilka/features/projects/harness/sections/SystemBehaviorDetailPanel.tsx'), 'utf8');

  it('does not create, activate, pause, or copy resources while saving title configuration', () => {
    expect(source).not.toContain('createTrigger.useMutation');
    expect(source).not.toContain('updateTrigger.useMutation');
    expect(source).not.toContain('copyAgentToProject.useMutation');
  });

  it('states that the title trigger must be configured manually', () => {
    expect(source).toContain('projects.this.behavior.is.managed.by.its.agency.configure.steps.bd3f68');
    expect(t('projects.this.behavior.is.managed.by.its.agency.configure.steps.bd3f68')).toContain('managed by its agency');
    expect(source).toContain('projects.if.it.is.not.in.the.project.yet.install.d35a56');
    expect(t('projects.this.behavior.is.managed.by.its.agency.configure.steps.bd3f68')).toContain('manually');
  });
});
