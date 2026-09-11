import { describe, expect, it } from 'bun:test';
import { ConflictException } from '@nestjs/common';
import { AgencyRouter } from '@/server/lilka/agencies/inbound/routers/agency.router';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';

for (const [Router, method, useCase, resourceType] of [
  [AgentRouter, 'deleteAgent', 'deleteAgentUseCase', 'agent'],
  [AgencyRouter, 'deleteAgency', 'deleteAgencyUseCase', 'agency'],
] as const) {
  describe(`${resourceType} deletion boundary`, () => {
    it('exposes a conflict with the blocking dependency instead of a generic server error', async () => {
      const router = Object.create(Router.prototype);
      router.logger = { info() {} };
      router[useCase] = {
        execute: async () => {
          throw new ConflictException({
            code: 'RESOURCE_IN_USE',
            resourceType,
            resourceId: 'owner',
            references: [
              { type: 'step', id: 'step-id', name: 'Approval workflow' },
              { type: 'task', id: 'task-id' },
            ],
          });
        },
      };
      await expect(router[method]({ id: 'owner' })).rejects.toMatchObject({ code: 'CONFLICT' });
      await expect(router[method]({ id: 'owner' })).rejects.toThrow('Approval workflow');
      await expect(router[method]({ id: 'owner' })).rejects.toThrow('task-id');
    });
    it('does not disguise an unrelated persistence failure as a dependency conflict', async () => {
      const router = Object.create(Router.prototype);
      router.logger = { info() {} };
      const failure = new Error('SQLite unavailable');
      router[useCase] = {
        execute: async () => {
          throw failure;
        },
      };
      await expect(router[method]({ id: 'owner' })).rejects.toBe(failure);
    });
  });
}

describe('agent identity mutation boundary', () => {
  it('returns explicit status codes for native identity, validation and name collisions', async () => {
    const { BadRequestException, ForbiddenException, NotFoundException } = await import('@nestjs/common');
    for (const [failure, code] of [
      [new ForbiddenException('native identity'), 'FORBIDDEN'],
      [new ConflictException('name taken'), 'CONFLICT'],
      [new BadRequestException('blank'), 'BAD_REQUEST'],
      [new NotFoundException('missing'), 'NOT_FOUND'],
    ] as const) {
      const router = Object.create(AgentRouter.prototype);
      router.logger = { info() {} };
      router.queryAgentByIdUseCase = { execute: async () => ({ id: 'fixture', behaviorKey: null }) };
      router.createAgentUseCase = router.updateAgentUseCase = {
        execute: async () => {
          throw failure;
        },
      };
      await expect(router.createAgent({ name: 'fixture' })).rejects.toMatchObject({ code, message: failure.message });
      await expect(router.updateAgent({ id: 'fixture', name: 'changed' })).rejects.toMatchObject({ code, message: failure.message });
    }
  });
});

describe('resource CRUD domain error boundaries', () => {
  it('preserves expected statuses for each create/update route and does not mask unexpected failures', async () => {
    const { BadRequestException, ForbiddenException, NotFoundException } = await import('@nestjs/common');
    const { CommandRouter } = await import('@/server/lilka/commands/inbound/routers/command.router');
    const { McpRouter } = await import('@/server/lilka/mcps/inbound/routers/mcp.router');
    const { TriggerRouter } = await import('@/server/lilka/triggers/inbound/routers/trigger.router');
    const { KnowledgeLabsRouter } = await import('@/server/lilka/knowledge-labs/inbound/routers/knowledge-labs.router');
    for (const [Router, methods] of [
      [
        AgencyRouter,
        [
          ['createAgency', 'createAgencyUseCase'],
          ['updateAgency', 'updateAgencyUseCase'],
        ],
      ],
      [
        CommandRouter,
        [
          ['createCommand', 'createCommandUseCase'],
          ['updateCommand', 'updateCommandUseCase'],
        ],
      ],
      [
        McpRouter,
        [
          ['createMcp', 'createMcpUseCase'],
          ['updateMcp', 'updateMcpUseCase'],
        ],
      ],
      [
        TriggerRouter,
        [
          ['createTrigger', 'createTriggerUseCase'],
          ['updateTrigger', 'updateTriggerUseCase'],
        ],
      ],
      [
        KnowledgeLabsRouter,
        [
          ['createLab', 'createLabUseCase'],
          ['updateLab', 'updateLabUseCase'],
        ],
      ],
    ] as const) {
      const router = Object.create(Router.prototype);
      router.logger = { info() {}, debug() {} };
      router.accessPolicy = { assertLabInProject: async () => {} };
      // Behavior-hub guards look up the existing resource before updating; provide a non-behavior stub.
      router.queryAgencyByIdUseCase = { execute: async () => ({ id: 'fixture', behaviorKey: null }) };
      router.queryAgentByIdUseCase = { execute: async () => ({ id: 'fixture', behaviorKey: null }) };
      for (const [method, useCase] of methods) {
        for (const [failure, code] of [
          [new ForbiddenException('ownership'), 'FORBIDDEN'],
          [new ConflictException('name taken'), 'CONFLICT'],
          [new BadRequestException('blank'), 'BAD_REQUEST'],
          [new NotFoundException('missing'), 'NOT_FOUND'],
        ] as const) {
          router[useCase] = {
            execute: async () => {
              throw failure;
            },
          };
          await expect(router[method]({ id: 'fixture', projectId: 'project', name: 'Name' })).rejects.toMatchObject({ code, message: failure.message });
        }
        const failure = new Error('Unexpected SQLite failure');
        router[useCase] = {
          execute: async () => {
            throw failure;
          },
        };
        await expect(router[method]({ id: 'fixture', projectId: 'project', name: 'Name' })).rejects.toBe(failure);
      }
    }
  });
});

it('maps Knowledge ownership rejection before invoking an update', async () => {
  const { ForbiddenException } = await import('@nestjs/common');
  const { KnowledgeLabsRouter } = await import('@/server/lilka/knowledge-labs/inbound/routers/knowledge-labs.router');
  const router = Object.create(KnowledgeLabsRouter.prototype);
  let writes = 0;
  router.accessPolicy = {
    assertLabInProject: async () => {
      throw new ForbiddenException('Foreign project');
    },
  };
  router.updateLabUseCase = {
    execute: async () => {
      writes++;
    },
  };
  await expect(router.updateLab({ id: 'lab', projectId: 'foreign', name: 'changed' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(writes).toBe(0);
});
