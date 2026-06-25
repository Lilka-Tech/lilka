import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { In, IsNull, type Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { StepEntity } from '../entities/step.entity';

export type StepCreateData = {
  agencyId: string;
  agentId?: string;
  subAgencyId?: string;
  name: string;
  description?: string;
  order?: number;
  parentId?: string;
  numberOfReexecutions?: number;
  allowedNextStepIds?: string[];
  maxRetries?: number;
};

export type StepUpdateData = {
  id: string;
  name?: string;
  description?: string;
  order?: number;
  agentId?: string | null;
  subAgencyId?: string | null;
  parentId?: string | null;
  numberOfReexecutions?: number;
  allowedNextStepIds?: string[];
  maxRetries?: number;
  executionContext?: any;
};

export abstract class StepRepository {
  abstract findAll(options?: { limit?: number; offset?: number }): Promise<{ data: StepEntity[]; total: number }>;
  abstract findById(id: string): Promise<StepEntity | null>;
  abstract findByAgency(agencyId: string): Promise<StepEntity[]>;
  abstract findSequenceByAgency(agencyId: string): Promise<StepEntity[]>;
  abstract create(data: StepCreateData): Promise<StepEntity>;
  abstract update(data: StepUpdateData): Promise<StepEntity | null>;
  abstract delete(id: string): Promise<import('typeorm').DeleteResult>;
  abstract findByAgencyIdOrdered(agencyId: string, deep: boolean): Promise<StepEntity[]>;
  abstract findByAgencyIdsOrdered(agencyIds: string[]): Promise<StepEntity[]>;
  abstract findRootStepsByAgency(agencyId: string): Promise<StepEntity[]>;
  abstract findChildrenByParentId(parentId: string): Promise<StepEntity[]>;
}
