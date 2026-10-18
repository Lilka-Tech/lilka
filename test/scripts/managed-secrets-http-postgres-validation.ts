/** Actual API tRPC + JWT + PostgreSQL guards, scoped to a disposable local QA identity. */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { DataSource } from 'typeorm';
import { API_ENTITIES } from '@/server/api/database/entities.registry';
import { BillingPlanEntity } from '@/server/api/billing/domain/entities/billing-plan.entity';
import { BillingCustomerEntity } from '@/server/api/billing/domain/entities/billing-customer.entity';
import { BillingSubscriptionEntity } from '@/server/api/billing/domain/entities/billing-subscription.entity';
import { TypeOrmBillingRepository } from '@/server/api/billing/outbound/adapters/typeorm-billing.repository';
const fixture = JSON.parse(await readFile(process.env.LILKA_RELOAD_SESSION_FILE!, 'utf8'));
const address = new URL(process.env.DATABASE_URL!);
assert.equal(address.hostname, '127.0.0.1');
assert.equal(address.port, '55439');
assert.equal(address.pathname, '/lilka_qa');
assert.equal(fixture.apiOrigin, 'http://127.0.0.1:59401');
const db = await new DataSource({ type: 'postgres', url: address.href, entities: API_ENTITIES, synchronize: false, ssl: false }).initialize();
const projectId = randomUUID(),
  otherProjectId = randomUUID(),
  otherUser = randomUUID(),
  subscriptionId = randomUUID();
const rpc = async (name: string, input: any, mutation = false, token: string | null = fixture.accessToken, tenant = fixture.tenantId) => {
  const response = await fetch(
    `${fixture.apiOrigin}/trpc/projectSecretRouter.${name}${mutation ? '' : `?input=${encodeURIComponent(JSON.stringify(input ?? null))}`}`,
    {
      method: mutation ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), 'x-lilka-tenant-id': tenant },
      ...(mutation ? { body: JSON.stringify(input) } : {}),
    },
  );
  const payload: any = await response.json();
  return { status: response.status, body: payload };
};
const successful = (result: any) => {
  assert(!result.body.error, JSON.stringify({ status: result.status, error: result.body.error?.message }));
  return result.body.result.data;
};
const rejected = (result: any, status = 403) => {
  assert(result.body.error);
  assert.equal(result.status, status);
};
const created: Array<{ id: string; scope: string }> = [];
try {
  const [tenant] = await db.query('SELECT name FROM api_tenant WHERE id=$1', [fixture.tenantId]);
  assert.equal(tenant?.name, 'Synthetic reload QA');
  await new TypeOrmBillingRepository(db.getRepository(BillingCustomerEntity), db.getRepository(BillingPlanEntity), db).currentPlan(fixture.tenantId);
  const pro = await db.getRepository(BillingPlanEntity).findOneByOrFail({ code: 'pro', active: true });
  await db
    .getRepository(BillingSubscriptionEntity)
    .insert({
      id: subscriptionId,
      tenantId: fixture.tenantId,
      planId: pro.id,
      status: 'active',
      effectiveAt: new Date(),
      currentPeriodEnd: new Date(Date.now() + 3600000),
    });
  await db.query('INSERT INTO marketplace_user_entity (id,"auth0Id","displayName",email) VALUES ($1,$2,$3,$4)', [
    otherUser,
    `managed-owner-${otherUser}`,
    'Synthetic managed owner',
    `${otherUser}@example.invalid`,
  ]);
  for (const [id, ownerId, role] of [
    [projectId, fixture.userId, 'manager'],
    [otherProjectId, otherUser, 'non_manager'],
  ]) {
    await db.query('INSERT INTO api_project (id,"tenantId","ownerId",name,snapshot,visibility) VALUES ($1,$2,$3,$4,$5,$6)', [
      id,
      fixture.tenantId,
      ownerId,
      'Synthetic managed QA',
      '{}',
      'private',
    ]);
    await db.query('INSERT INTO api_project_member (id,"projectId","userId",role) VALUES ($1,$2,$3,$4)', [randomUUID(), id, fixture.userId, role]);
  }
  for (const [scope, method, input] of [
    ['project', 'createProjectSecret', { projectId }],
    ['user', 'createUserSecret', {}],
    ['user_project', 'createUserProjectSecret', { projectId }],
  ] as const) {
    const result = successful(await rpc(method, { ...input, name: 'HTTP_MANAGED_SAME_NAME', value: `synthetic-managed-${scope}` }, true));
    created.push({ id: result.id, scope });
    assert.deepEqual(Object.keys(result), ['id']);
  }
  const metadata = successful(await rpc('listProjectSecrets', { projectId }));
  assert.equal(metadata.length, 1);
  assert(!JSON.stringify(metadata).includes('vaultRef'));
  assert(!JSON.stringify(metadata).includes('synthetic-managed'));
  assert.deepEqual(successful(await rpc('revealProjectSecret', { projectId, secretId: created[0].id }, true)), { value: 'synthetic-managed-project' });
  assert.deepEqual(successful(await rpc('revealUserSecret', { secretId: created[1].id }, true)), { value: 'synthetic-managed-user' });
  assert.deepEqual(successful(await rpc('revealUserProjectSecret', { projectId, secretId: created[2].id }, true)), { value: 'synthetic-managed-user_project' });
  rejected(await rpc('listProjectSecrets', { projectId }, false, null));
  rejected(await rpc('listProjectSecrets', { projectId }, false, fixture.accessToken, randomUUID()), 404);
  rejected(await rpc('createProjectSecret', { projectId: otherProjectId, name: 'DENIED_ROLE', value: 'synthetic-only' }, true));
  await db.getRepository(BillingSubscriptionEntity).update(subscriptionId, { status: 'canceled' });
  rejected(await rpc('createProjectSecret', { projectId, name: 'DENIED_FREE', value: 'synthetic-only' }, true));
  rejected(await rpc('revokeProjectSecret', { projectId, secretId: created[0].id }, true));
  assert.equal(successful(await rpc('listProjectSecrets', { projectId })).length, 1);
  assert.deepEqual(successful(await rpc('revealProjectSecret', { projectId, secretId: created[0].id }, true)), { value: 'synthetic-managed-project' });
  await db.getRepository(BillingSubscriptionEntity).update(subscriptionId, { status: 'active' });
  for (const row of created) {
    const method = row.scope === 'project' ? 'revokeProjectSecret' : row.scope === 'user' ? 'revokeUserSecret' : 'revokeUserProjectSecret';
    successful(await rpc(method, { secretId: row.id, ...(row.scope === 'user' ? {} : { projectId }) }, true));
  }
  assert.equal(successful(await rpc('listProjectSecrets', { projectId }))[0].status, 'revoked');
  const [audit] = await db.query('SELECT count(*)::int AS count FROM api_project_secret_audit_event WHERE "actorUserId"=$1', [fixture.userId]);
  assert(audit.count >= 10);
  const [journal] = await db.query('SELECT count(*)::int AS count FROM cloud_secret_vault_journal WHERE "tenantId"=$1 AND state=$2', [
    fixture.tenantId,
    'retired',
  ]);
  assert(journal.count >= 3);
  const result = {
    pass: true,
    realApiJwtPostgres: true,
    managedScopes: ['project', 'user', 'user_project'],
    metadataOnly: true,
    explicitAuditedReveal: true,
    revoked: true,
    anonymousDenied: true,
    crossTenantDenied: true,
    roleDenied: true,
    freeWriteDenied: true,
    downgradeReadPreserved: true,
    durableRetirements: true,
  };
  await mkdir('output/desktop-pending-resolution-20261017', { recursive: true });
  await writeFile('output/desktop-pending-resolution-20261017/managed-http-result.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  await db.query('DELETE FROM api_secret_share WHERE "secretId" IN (SELECT id::text FROM api_project_secret_metadata WHERE "ownerId" IN ($1,$2))', [
    fixture.userId,
    projectId,
  ]);
  await db.query('DELETE FROM api_project_secret_metadata WHERE "ownerId" IN ($1,$2)', [fixture.userId, projectId]);
  await db.query('DELETE FROM api_project_secret_audit_event WHERE "actorUserId"=$1', [fixture.userId]);
  await db.query('DELETE FROM cloud_secret_vault_journal WHERE "tenantId"=$1', [fixture.tenantId]);
  await db.query('DELETE FROM api_project_member WHERE "projectId" IN ($1,$2)', [projectId, otherProjectId]);
  await db.query('DELETE FROM api_project WHERE id IN ($1,$2)', [projectId, otherProjectId]);
  await db.query('DELETE FROM marketplace_user_entity WHERE id=$1', [otherUser]);
  await db.getRepository(BillingSubscriptionEntity).delete(subscriptionId);
  await db.destroy();
}
