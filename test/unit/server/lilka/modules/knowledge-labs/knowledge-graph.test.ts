import { afterEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { EntityExtractorService } from '@/server/lilka/knowledge-labs/domain/services/entity-extractor.service';
import { KnowledgeGraphService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-graph.service';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) await db.destroy();
});

async function makeDb() {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  databases.push(db);
  await db.query('CREATE TABLE knowledge_chunk_entity(id text PRIMARY KEY, labId text, sourceId text, sourceVersionId text, entities text)');
  await db.query('CREATE TABLE knowledge_source_entity(id text PRIMARY KEY, status text, publishedVersionId text)');
  await db.query(
    'CREATE TABLE knowledge_entity_edge_entity(id text PRIMARY KEY, labId text, sourceEntity text, targetEntity text, weight integer, createdAt text, updatedAt text)',
  );
  return db;
}

it('extracts proper-noun phrases, quoted terms and identifiers deterministically', () => {
  const extractor = new EntityExtractorService();
  const entities = extractor.extract('The Payment Container uses GTM and the "checkout_session" via processCharge.');
  expect(entities).toContain('Payment Container');
  expect(entities).toContain('GTM');
  expect(entities).toContain('checkout_session');
  expect(entities).toContain('processCharge');
  // Deterministic: same input yields identical output.
  expect(extractor.extract('The Payment Container uses GTM and the "checkout_session" via processCharge.')).toEqual(entities);
});

it('excludes stop-words (English and Portuguese) even when capitalized', () => {
  const extractor = new EntityExtractorService();
  // Leading capitalized stop-word is stripped from a phrase; standalone stop-words never appear.
  const en = extractor.extract('The And For With That This From Into Your You Are Was Were report');
  expect(en).not.toContain('The');
  expect(en).not.toContain('And');
  expect(en).not.toContain('This');
  const pt = extractor.extract('O Os As E Um Uma Dos Das Não Com Para Que relatório');
  for (const stop of ['O', 'Os', 'As', 'E', 'Um', 'Uma', 'Dos', 'Das', 'Não', 'Com', 'Para', 'Que']) {
    expect(pt).not.toContain(stop);
  }
});

it('strips a leading stop-word from a proper-noun phrase but keeps the salient tail', () => {
  const extractor = new EntityExtractorService();
  const entities = extractor.extract('The Payment Gateway processes cards.');
  expect(entities).toContain('Payment Gateway');
  expect(entities).not.toContain('The Payment Gateway');
});

it('rejects tokens shorter than the minimum and longer than the maximum length', () => {
  const extractor = new EntityExtractorService();
  // A single-char capital is below MIN_LENGTH (2); separated by lowercase so it is its own token.
  const tiny = extractor.extract('X is a value and Deployment matters');
  expect(tiny).not.toContain('X');
  expect(tiny).toContain('Deployment');
  // A 70-char token exceeds MAX_LENGTH (64) → excluded; a 10-char one is kept. Separate with
  // lowercase words so the proper-noun matcher does not merge them into one phrase.
  const long = 'X'.repeat(70);
  const shortName = 'Y'.repeat(10);
  const out = extractor.extract(`${long} then ${shortName} ok`);
  expect(out).toContain(shortName);
  expect(out).not.toContain(long);
});

it('extracts quoted terms and identifier tokens; ignores empty/whitespace input', () => {
  const extractor = new EntityExtractorService();
  expect(extractor.extract('')).toEqual([]);
  expect(extractor.extract('   ')).toEqual([]);
  const quoted = extractor.extract('use the "checkout flow" and the `retry_policy` here');
  expect(quoted).toContain('checkout flow');
  expect(quoted).toContain('retry_policy');
  const ids = extractor.extract('call processCharge and read snake_case_value and kebab-cased-id');
  expect(ids).toContain('processCharge');
  expect(ids).toContain('snake_case_value');
  expect(ids).toContain('kebab-cased-id');
});

it('caps the number of extracted entities per call', () => {
  const extractor = new EntityExtractorService();
  // Separate each proper noun with a lowercase word so they are distinct entities, not one phrase.
  const many = Array.from({ length: 40 }, (_, i) => `Entity${i} x`).join(' ');
  const out = extractor.extract(many);
  expect(out.length).toBe(24);
});

it('de-duplicates entities case-insensitively, preserving first display form', () => {
  const extractor = new EntityExtractorService();
  const out = extractor.extract('Payment payment PAYMENT flows');
  expect(out.filter((e) => e.toLowerCase() === 'payment')).toHaveLength(1);
});

it('builds weighted co-occurrence edges and returns a bounded graph and neighbors', async () => {
  const db = await makeDb();
  await db.query("INSERT INTO knowledge_source_entity VALUES('s1','ready','v1')");
  // Two chunks: A+B+C together, then A+B again → edge A-B weight 2, others weight 1.
  await db.query(`INSERT INTO knowledge_chunk_entity VALUES('c1','lab','s1','v1','["Alpha","Beta","Gamma"]')`);
  await db.query(`INSERT INTO knowledge_chunk_entity VALUES('c2','lab','s1','v1','["Alpha","Beta"]')`);

  const graph = new KnowledgeGraphService(db);
  const { edges } = await graph.rebuildForLab('lab' as never);
  expect(edges).toBe(3); // A-B, A-C, B-C

  const stored = (await db.query('SELECT sourceEntity, targetEntity, weight FROM knowledge_entity_edge_entity ORDER BY weight DESC, sourceEntity')) as Array<{
    sourceEntity: string;
    targetEntity: string;
    weight: number;
  }>;
  const ab = stored.find((e) => e.sourceEntity === 'Alpha' && e.targetEntity === 'Beta');
  expect(ab?.weight).toBe(2);

  const result = await graph.getGraph('lab' as never);
  expect(result.nodes.map((n) => n.id).sort()).toEqual(['Alpha', 'Beta', 'Gamma']);
  expect(result.edges.length).toBe(3);
  // Alpha has the highest degree (2 + 1 + 1... edges A-B(2), A-C(1) => degree 3).
  expect(result.nodes[0].id).toBe('Alpha');

  const neighbors = await graph.neighbors('lab' as never, ['Alpha']);
  const neighborNames = neighbors.map((n) => n.entity).sort();
  expect(neighborNames).toEqual(['Beta', 'Gamma']);
  // Beta co-occurs with Alpha twice, so it ranks first.
  expect(neighbors[0].entity).toBe('Beta');
});

it('is idempotent: rebuilding replaces edges wholesale', async () => {
  const db = await makeDb();
  await db.query("INSERT INTO knowledge_source_entity VALUES('s1','ready','v1')");
  await db.query(`INSERT INTO knowledge_chunk_entity VALUES('c1','lab','s1','v1','["X","Y"]')`);
  const graph = new KnowledgeGraphService(db);
  await graph.rebuildForLab('lab' as never);
  await graph.rebuildForLab('lab' as never);
  const rows = (await db.query('SELECT COUNT(*) AS count FROM knowledge_entity_edge_entity')) as Array<{ count: number }>;
  expect(Number(rows[0].count)).toBe(1);
});
