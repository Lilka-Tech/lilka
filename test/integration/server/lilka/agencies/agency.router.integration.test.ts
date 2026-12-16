import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { LineRouter } from '@/server/lilka/agencies/inbound/routers/line.router';
import { createTestApp } from '../setup';

let app: any;
let lineRouter: LineRouter;

beforeAll(async () => {
  ({ app } = await createTestApp([AgencyModule]));
  lineRouter = app.get(LineRouter);
});

afterAll(async () => {
  await app.close();
});

describe('AgencyRouter integration', () => {
  let agencyId: any;

  it('creates an agency through router', async () => {
    const agency = await lineRouter.createLine({
      name: 'Test Agency',
      description: 'Test agency description',
      outputFormat: 'md' as any,
    });
    expect(agency).not.toBeNull();
    expect(agency!.id).toBeDefined();
    agencyId = agency!.id;
  });

  it('queries agencies through router', async () => {
    const agencies = await lineRouter.queryLines();
    expect(agencies).not.toBeNull();
    expect(agencies!.length).toBeGreaterThanOrEqual(1);
    expect(agencies!.some((a) => a.id === agencyId)).toBe(true);
  });

  it('queries agency by id through router', async () => {
    const found = await lineRouter.queryLineById({ id: agencyId });
    expect(found).not.toBeNull();
    expect(found!.name).toBe('Test Agency');
  });

  it('updates agency through router', async () => {
    const updated = await lineRouter.updateLine({ id: agencyId, name: 'Updated Agency' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('Updated Agency');
  });

  it('deletes agency through router', async () => {
    await lineRouter.deleteLine({ id: agencyId });
    await expect(lineRouter.queryLineById({ id: agencyId })).rejects.toThrow();
  });
});
