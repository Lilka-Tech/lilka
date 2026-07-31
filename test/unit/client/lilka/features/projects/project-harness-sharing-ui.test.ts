import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const projectFile = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf-8');

describe('Project Harness sharing UI', () => {
  const teamPanel = () => projectFile('src/client/lilka/features/projects/components/ProjectTeamPanel.tsx');

  it('shows an invite token only from a create or rotate response, never from a project query', () => {
    const source = teamPanel();
    expect(source).toContain('setInviteToken(result.inviteToken)');
    expect(source).toContain('setInviteToken(created.token)');
    expect(source).not.toContain('remoteQuery.data?.inviteCode');
    expect(source).not.toContain('inviteCode');
  });

  it('exposes owner-only invite and member management through the marketplace contracts', () => {
    const source = teamPanel();
    for (const procedure of [
      'createProjectInvite',
      'rotateProjectInvite',
      'revokeProjectInvite',
      'listProjectMembers',
      'setProjectMemberRole',
      'removeProjectMember',
    ]) {
      expect(source).toContain(`projectRouter.${procedure}`);
    }
    expect(source).toContain('isShared && isOwner');
  });

  it('makes local credential and review boundaries visible to collaborators', () => {
    const source = teamPanel();
    expect(source).toContain('Providers,');
    expect(source).toContain('API keys,');
    expect(source).toContain('conexões OAuth, sessões Browser autenticadas');
    expect(source).toContain('Triggers e melhorias chegam em revisão');
    expect(source).toContain('modelo local compatível');
  });

  it('creates the first remote invite after publishing rather than storing a reusable project secret', () => {
    const source = projectFile('src/client/lilka/features/projects/sync/ProjectSyncOrchestrator.ts');
    expect(source).toContain('createProjectInvite.mutate(remote.id)');
    expect(source).toContain('joinByInvite.mutate({ token })');
    expect(source).not.toContain('remote.inviteCode');
  });
});
