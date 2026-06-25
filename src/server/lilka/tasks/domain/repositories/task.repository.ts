import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Between, type FindOptionsWhere, IsNull, Repository } from 'typeorm';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskEntity } from '../entities/task.entity';
import type { TaskCreatePayload as TaskCreateData, TaskType, TaskUpdatePayload as TaskUpdateData } from '../types/task.types';

export abstract class TaskRepository {
  abstract findAll(filter?: { type?: TaskType; status?: TaskEntity['status']; agencyId?: string }): Promise<TaskEntity[]>;
  abstract findById(id: string): Promise<TaskEntity | null>;
  abstract findByStatus(status: TaskEntity['status']): Promise<TaskEntity[]>;
  abstract findByAgencyId(agencyId: string): Promise<TaskEntity[]>;
  abstract findByDependsOnTaskId(dependsOnTaskId: string, statuses?: TaskEntity['status'][]): Promise<TaskEntity[]>;
  abstract create(data: TaskCreateData): Promise<TaskEntity | null>;
  abstract createMany(inputs: TaskCreateData[]): Promise<TaskEntity[]>;
  abstract update(input: TaskUpdateData): Promise<TaskEntity | null>;
  abstract delete(id: string): Promise<TaskEntity | null>;
  abstract save(task: TaskEntity): Promise<TaskEntity>;
  abstract updateStatus(id: string, status: TaskEntity['status']): Promise<void>;
  abstract updateExecutionState(id: string, status: TaskEntity['status'], output?: string | null): Promise<void>;
  abstract resetForRetry(id: string): Promise<void>;
  abstract updateExecutionMetrics(id: string, metrics: { tokensIn?: number | null; tokensOut?: number | null; costUsd?: number | null; durationMs?: number | null }): Promise<void>;
  abstract findUsageInPeriodForProfile(userProfileId: string, periodStart: Date, periodEnd: Date): Promise<Array<{ tokensIn: number | null; tokensOut: number | null; costUsd: number | null; status: TaskEntity['status'] }>>;
  abstract findUsageForAgent(agentId: string, sinceDate: Date, userProfileId?: string): Promise<{ executions: number; tokensTotal: number; costUsdTotal: number; durationMsAvg: number | null }>;
}
