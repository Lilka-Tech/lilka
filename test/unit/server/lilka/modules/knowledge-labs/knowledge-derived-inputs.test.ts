import { expect, it } from 'bun:test';
import { CreateArtifactSchema, CreateNoteSchema, UpdateArtifactSchema, UpdateNoteSchema } from '@/server/lilka/knowledge-labs/inbound/dtos/knowledge-labs.dto';

const id = '11111111-1111-4111-8111-111111111111';
for (const [name, schema, base] of [
  ['create note', CreateNoteSchema, { labId: id, projectId: id, title: 'Title', content: 'Content' }],
  ['update note', UpdateNoteSchema, { id, projectId: id, title: 'Title', content: 'Content' }],
  ['create artifact', CreateArtifactSchema, { labId: id, projectId: id, artifactType: 'document', title: 'Title', content: 'Content' }],
  ['update artifact', UpdateArtifactSchema, { id, projectId: id, title: 'Title', content: 'Content' }],
] as const) {
  it(`${name} rejects blank titles and bodies while preserving authored formatting`, () => {
    for (const blank of ['', ' ', '\t\n']) {
      expect(schema.safeParse({ ...base, title: blank }).success).toBe(false);
      expect(schema.safeParse({ ...base, content: blank }).success).toBe(false);
    }
    const parsed = schema.parse({ ...base, title: ' Trimmed title ', content: '  Code indentation\n\n' });
    expect(parsed.title).toBe('Trimmed title');
    expect(parsed.content).toBe('  Code indentation\n\n');
  });
}
