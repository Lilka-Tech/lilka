import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';
import { ProjectMembershipService } from '@/server/api/projects/domain/services/project-membership.service';
import { CloudModule } from '@/server/apps/coding-agents/cloud/cloud.module';
import {
  CloudProjectMembershipContract,
  CloudSharingEntitlementContract,
} from '@/server/apps/coding-agents/cloud/domain/contracts/cloud-project-access.contract';
import { CloudStorageLedgerContract } from '@/server/apps/coding-agents/cloud/domain/contracts/cloud-storage-ledger.contract';

test.each([
  [CloudProjectMembershipContract, ProjectMembershipService],
  [CloudSharingEntitlementContract, EntitlementPolicy],
  [CloudStorageLedgerContract, UsageLedgerService],
])('cloud contract %p resolves the existing provider instance', async (contract, implementation) => {
  const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, CloudModule) as Array<{ provide?: unknown; useExisting?: unknown }>;
  const binding = providers.find((provider) => provider.provide === contract);
  const instance = { marker: 'existing-singleton' };
  expect(binding?.useExisting).toBe(implementation);
  const module = await Test.createTestingModule({ providers: [binding as never, { provide: implementation, useValue: instance }] }).compile();
  try {
    expect(module.get(contract)).toBe(instance);
  } finally {
    await module.close();
  }
});
