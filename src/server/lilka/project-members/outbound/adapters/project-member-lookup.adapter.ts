import { Injectable } from '@nestjs/common';
import {
  ProjectMemberLookupContract,
  type ProjectMemberInfo,
} from '@/server/lilka/project-authorization/domain/contracts/project-member-lookup.contract';
import { ProjectMemberRepository } from '../../domain/repositories/project-member.repository';

@Injectable()
export class ProjectMemberLookupAdapter implements ProjectMemberLookupContract {
  constructor(private readonly memberRepository: ProjectMemberRepository) {}

  async findMember(projectId: string, userId: string): Promise<ProjectMemberInfo | null> {
    return this.memberRepository.findByProjectAndUser(projectId, userId);
  }

  async findMembersByProject(projectId: string): Promise<ProjectMemberInfo[]> {
    return this.memberRepository.findByProject(projectId);
  }
}
