import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryDeepPartialEntity, Repository } from 'typeorm';
import { ProjectEntity } from '../../domain/entities/project.entity';
import { ProjectMemberEntity } from '../../domain/entities/project-member.entity';
import { ProjectRepository } from '../../domain/repositories/project.repository';

@Injectable()
export class TypeOrmProjectRepository extends ProjectRepository {
  constructor(
    @InjectRepository(ProjectEntity)
    private readonly projectRepo: Repository<ProjectEntity>,
    @InjectRepository(ProjectMemberEntity)
    private readonly memberRepo: Repository<ProjectMemberEntity>,
  ) {
    super();
  }

  async findById(id: string): Promise<ProjectEntity | null> {
    return this.projectRepo.findOne({ where: { id } });
  }

  async findByInviteCode(code: string): Promise<ProjectEntity | null> {
    return this.projectRepo.findOne({ where: { inviteCode: code } });
  }

  async findByOwnerId(ownerId: string): Promise<ProjectEntity[]> {
    return this.projectRepo.find({ where: { ownerId } });
  }

  async findByMemberId(userId: string): Promise<ProjectEntity[]> {
    const members = await this.memberRepo.find({ where: { userId }, relations: ['project'] });
    return members.map((m) => m.project);
  }

  async save(project: Partial<ProjectEntity>): Promise<ProjectEntity> {
    if (project.id) {
      await this.projectRepo.update(project.id, project as QueryDeepPartialEntity<ProjectEntity>);
      return (await this.projectRepo.findOne({ where: { id: project.id } }))!;
    }
    return this.projectRepo.save(this.projectRepo.create(project));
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
    return this.memberRepo.find({ where: { projectId } });
  }
}
