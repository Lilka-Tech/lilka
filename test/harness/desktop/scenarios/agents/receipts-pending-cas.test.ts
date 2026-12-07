import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import type { ModuleRef } from '@nestjs/core';
import { DataSource, EntitySchema } from 'typeorm';
import { AcpDelegationInvocationEntity } from '@/server/lilka/acps/domain/entities/acp-delegation-invocation.entity';
import { activeAcpDelegationInvocations } from '@/server/lilka/acps/domain/services/acp-delegation-active';
import { AcpDelegationReceiptsService } from '@/server/lilka/acps/domain/services/acp-delegation-receipts.service';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';

test('A05 running receipt stale CAS/active fence/concurrent closures and changed owner preserve SQL authority', async () => {
  if (!process.env.LILKA_DATA_DIR) throw Error('PRIVATE_H01_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'a05-'));
  const projectId = randomUUID(),
    callerId = randomUUID(),
    principal = randomUUID(),
    id = 'a'.repeat(64),
    createdAt = '2026-10-21 00:00:00';
  const entities = [
    new EntitySchema({
      name: 'ProjectEntity',
      target: ProjectEntity,
      tableName: 'project_entity',
      columns: { id: { type: String, primary: true }, ownerId: { type: String } },
    }),
    new EntitySchema({
      name: 'AgentEntity',
      target: AgentEntity,
      tableName: 'agent_entity',
      columns: { id: { type: String, primary: true }, scopeProjectId: { type: String } },
    }),
    new EntitySchema({
      name: 'AcpDelegationInvocationEntity',
      target: AcpDelegationInvocationEntity,
      tableName: 'acp_delegation_invocation',
      columns: {
        id: { type: String, primary: true },
        projectId: { type: String },
        principalId: { type: String },
        runId: { type: String },
        callerId: { type: String },
        targets: { type: 'simple-json' },
        inputHash: { type: String },
        state: { type: String },
        resolutionAudit: { type: 'simple-json', nullable: true },
        result: { type: 'text', nullable: true },
        createdAt: { type: 'datetime' },
      },
    }),
  ];
  const db = await new DataSource({ type: 'sqlite', database: path.join(root, 'receipts.sqlite'), entities, synchronize: true }).initialize();
  let reads = 0,
    changeOwner = false;
  const modules = {
    get: () => ({
      getOrCreateDefault: async () => {
        reads++;
        if (changeOwner && reads === 2) await db.query('UPDATE project_entity SET ownerId=?', [randomUUID()]);
        return { id: principal, activeAccountId: principal };
      },
    }),
  } as unknown as ModuleRef;
  const service = new AcpDelegationReceiptsService(db, modules),
    input = { projectId, callerId, id, expectedCreatedAt: createdAt, confirmation: 'close-unknown-without-reexecution' as const };
  const state = async () => (await db.query('SELECT state,result,resolutionAudit FROM acp_delegation_invocation WHERE id=?', [id]))[0];
  try {
    await db.query('INSERT INTO project_entity VALUES(?,?)', [projectId, principal]);
    await db.query('INSERT INTO agent_entity VALUES(?,?)', [callerId, projectId]);
    await db.query(
      'INSERT INTO acp_delegation_invocation(id,projectId,principalId,runId,callerId,targets,inputHash,state,createdAt) VALUES(?,?,?,?,?,?,?,?,?)',
      [id, projectId, principal, randomUUID(), callerId, '[]', 'hash', 'running', createdAt],
    );
    await expect(service.closeUnknown({ ...input, expectedCreatedAt: 'stale' })).rejects.toThrow('Receipt state changed');
    expect((await state()).state).toBe('running');
    activeAcpDelegationInvocations.add(id);
    await expect(service.closeUnknown(input)).rejects.toThrow('still active');
    activeAcpDelegationInvocations.delete(id);
    reads = 0;
    changeOwner = true;
    await expect(service.closeUnknown(input)).rejects.toThrow('current project owner');
    expect((await state()).state).toBe('running');
    expect((await db.query('SELECT ownerId FROM project_entity WHERE id=?', [projectId]))[0].ownerId).toBe(principal);
    changeOwner = false;
    await db.query('UPDATE project_entity SET ownerId=?', [principal]);
    const outcomes = await Promise.allSettled([service.closeUnknown(input), service.closeUnknown(input)]);
    expect(outcomes.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((x) => x.status === 'rejected')).toHaveLength(1);
    const loser = outcomes.find((x) => x.status === 'rejected');
    if (loser?.status === 'rejected') expect(loser.reason.message).toBe('Receipt state changed; refresh before reconciling');
    const row = await state();
    expect(row.state).toBe('reconciled');
    expect(JSON.parse(row.resolutionAudit).noReexecutionAuthorized).toBe(true);
    expect(JSON.parse(row.result).code).toBe('ACP_DELEGATION_RECONCILED_UNKNOWN');
  } finally {
    activeAcpDelegationInvocations.delete(id);
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
});
