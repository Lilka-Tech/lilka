import { describe, expect, it, mock } from 'bun:test';
import { TypeOrmProjectRepository } from '@/server/api/projects/outbound/adapters/typeorm-project.repository';

describe('TypeOrmProjectRepository.createWithOwnerMember', () => {
  it('creates the owner member row with the manager role', async () => {
    let createdMember: unknown;
    const transaction = mock(async (callback: (manager: any) => Promise<unknown>) => {
      const projectRepository = {
        create: (project: any) => project,
        save: async (project: any) => ({ id: 'project-1', ...project }),
      };
      const memberRepository = {
        create: (member: any) => {
          createdMember = member;
          return member;
        },
        save: async (member: any) => member,
      };
      const manager = {
        getRepository: (entity: { name: string }) => (entity.name === 'ProjectEntity' ? projectRepository : memberRepository),
      };
      return callback(manager);
    });
    const repository = new TypeOrmProjectRepository({ manager: { transaction } } as any, {} as any, {} as any);

    await repository.createWithOwnerMember({ name: 'Workspace' }, 'owner-1');

    expect(createdMember).toEqual({ projectId: 'project-1', userId: 'owner-1', role: 'manager' });
  });
});
