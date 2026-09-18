import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, QueryDeepPartialEntity, Repository } from 'typeorm';
import { ProjectEntity } from '../../domain/entities/project.entity';
import { ProjectInviteEntity } from '../../domain/entities/project-invite.entity';
import { ProjectMemberEntity } from '../../domain/entities/project-member.entity';
import type { ProjectRole } from '../../domain/policies/project-access.policy';
import { ProjectRepository } from '../../domain/repositories/project.repository';

@Injectable()
export class TypeOrmProjectRepository extends ProjectRepository {
  constructor(
    @InjectRepository(ProjectEntity)
    private readonly projectRepo: Repository<ProjectEntity>,
    @InjectRepository(ProjectMemberEntity)
    private readonly memberRepo: Repository<ProjectMemberEntity>,
    @InjectRepository(ProjectInviteEntity)
    private readonly inviteRepo: Repository<ProjectInviteEntity>,
  ) {
    super();
  }

  async findById(id: string, tenantId?: string): Promise<ProjectEntity | null> {
    return this.projectRepo.findOne({ where: { id, ...(tenantId ? { tenantId } : {}) } });
  }

  async findByOwnerId(ownerId: string): Promise<ProjectEntity[]> {
    return this.projectRepo.find({ where: { ownerId } });
  }

  async findByMemberId(userId: string, tenantId?: string): Promise<ProjectEntity[]> {
    const members = await this.memberRepo.find({ where: { userId }, relations: ['project'] });
    return members
      .map((member) => Object.assign(member.project, { membershipRole: member.role as ProjectEntity['membershipRole'] }))
      .filter((project) => !tenantId || project.tenantId === tenantId);
  }

  async save(project: Partial<ProjectEntity>): Promise<ProjectEntity> {
    if (project.id) {
      await this.projectRepo.update(project.id, project as QueryDeepPartialEntity<ProjectEntity>);
      const saved = await this.projectRepo.findOne({ where: { id: project.id } });
      if (!saved) throw new Error(`Project not found after update: ${project.id}`);
      return saved;
    }
    return this.projectRepo.save(this.projectRepo.create(project));
  }

  async createWithOwnerMember(project: Partial<ProjectEntity>, ownerId: string): Promise<ProjectEntity> {
    return this.projectRepo.manager.transaction(async (manager) => {
      const projectRepository = manager.getRepository(ProjectEntity);
      const memberRepository = manager.getRepository(ProjectMemberEntity);
      const savedProject = await projectRepository.save(projectRepository.create(project));
      await memberRepository.save(
        memberRepository.create({
          projectId: savedProject.id,
          userId: ownerId,
          role: 'manager',
        }),
      );
      return savedProject;
    });
  }

  async updateSnapshotIfVersionMatches(id: string, expectedVersion: number, snapshot: Record<string, unknown>): Promise<ProjectEntity | null> {
    const result = await this.projectRepo.update(
      { id, version: expectedVersion },
      {
        snapshot: snapshot as QueryDeepPartialEntity<ProjectEntity>['snapshot'],
        version: expectedVersion + 1,
      },
    );

    if (!result.affected) return null;
    return this.findById(id);
  }

  async delete(id: string): Promise<void> {
    await this.projectRepo.delete(id);
  }

  async findMember(projectId: string, userId: string): Promise<ProjectMemberEntity | null> {
    return this.memberRepo.findOne({ where: { projectId, userId } });
  }

  async addMember(data: Partial<ProjectMemberEntity>): Promise<ProjectMemberEntity> {
    return this.memberRepo.save(this.memberRepo.create(data));
  }

  async findMembers(projectId: string): Promise<ProjectMemberEntity[]> {
    return this.memberRepo.find({ where: { projectId }, relations: ['user'], order: { joinedAt: 'ASC' } });
  }

  async updateMemberRole(projectId: string, userId: string, role: ProjectRole): Promise<boolean> {
    const result = await this.memberRepo.update({ projectId, userId }, { role });
    return Boolean(result.affected);
  }

  async removeMember(projectId: string, userId: string): Promise<boolean> {
    const result = await this.memberRepo.delete({ projectId, userId });
    return Boolean(result.affected);
  }

  async createInvite(data: Partial<ProjectInviteEntity>): Promise<ProjectInviteEntity> {
    return this.inviteRepo.save(this.inviteRepo.create(data));
  }

  async findInvites(projectId: string): Promise<ProjectInviteEntity[]> {
    return this.inviteRepo.find({ where: { projectId }, order: { createdAt: 'DESC' } });
  }

  async revokeInvite(projectId: string, inviteId: string, revokedAt: Date): Promise<boolean> {
    const result = await this.inviteRepo.update({ id: inviteId, projectId, revokedAt: IsNull() }, { revokedAt });
    return Boolean(result.affected);
  }

  async joinByActiveInvite(
    tokenHash: string,
    userId: string,
    now: Date,
    tenantId?: string,
  ): Promise<{ status: 'joined'; project: ProjectEntity } | { status: 'already-member'; project: ProjectEntity } | { status: 'invalid' }> {
    return this.projectRepo.manager.transaction(async (manager) => {
      const inviteRepository = manager.getRepository(ProjectInviteEntity);
      const memberRepository = manager.getRepository(ProjectMemberEntity);
      const projectRepository = manager.getRepository(ProjectEntity);
      const inviteQuery = inviteRepository.createQueryBuilder('invite').where('invite.tokenHash = :tokenHash', { tokenHash });
      // SQLite serializes writers and does not implement SELECT ... FOR UPDATE.
      // PostgreSQL still takes a row lock to make concurrent joins deterministic.
      if (manager.connection.options.type !== 'sqlite') inviteQuery.setLock('pessimistic_write');
      const invite = await inviteQuery.getOne();
      if (!invite || invite.revokedAt || invite.expiresAt <= now) return { status: 'invalid' as const };

      const project = await projectRepository.findOne({ where: { id: invite.projectId } });
      if (!project || project.visibility !== 'shared' || (tenantId && project.tenantId !== tenantId)) return { status: 'invalid' as const };
      const existing = await memberRepository.findOne({ where: { projectId: project.id, userId } });
      if (existing) return { status: 'already-member' as const, project };
      const inserted = await memberRepository
        .createQueryBuilder()
        .insert()
        .into(ProjectMemberEntity)
        .values({ projectId: project.id, userId, role: invite.role as ProjectRole })
        .orIgnore()
        .execute();
      return inserted.identifiers.length > 0 ? { status: 'joined' as const, project } : { status: 'already-member' as const, project };
    });
  }
}
