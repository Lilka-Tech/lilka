import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { CustomToolsMigrationSeed } from '@/server/lilka/tools/outbound/bootstrap/custom-tools-migration.seed';

describe('CustomToolsMigrationSeed', () => {
  let dataSource: DataSource | undefined;
  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('preserves legacy rows and removes only the global name uniqueness', async () => {
    dataSource = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [], synchronize: false }).initialize();
    await dataSource.query(
      `CREATE TABLE tools (id varchar PRIMARY KEY NOT NULL, name varchar NOT NULL UNIQUE, description varchar NOT NULL, source varchar NOT NULL, parametersSchema text NOT NULL, descriptionEdited boolean NOT NULL DEFAULT 0, groupId varchar)`,
    );
    await dataSource.query(`INSERT INTO tools (id,name,description,source,parametersSchema) VALUES ('legacy','read_file','Read','internal','{}')`);
    await new CustomToolsMigrationSeed(dataSource).onModuleInit();
    expect((await dataSource.query(`SELECT name, kind, status FROM tools WHERE id='legacy'`))[0]).toEqual({
      name: 'read_file',
      kind: 'builtin',
      status: 'ready',
    });
    await dataSource.query(
      `INSERT INTO tools (id,name,description,source,parametersSchema,kind,projectId,ref,runtimeName,status) VALUES ('a','same','A','custom','{}','custom','p1','tool:a','same','ready')`,
    );
    await dataSource.query(
      `INSERT INTO tools (id,name,description,source,parametersSchema,kind,projectId,ref,runtimeName,status) VALUES ('b','same','B','custom','{}','custom','p2','tool:b','same','ready')`,
    );
    await expect(
      dataSource.query(
        `INSERT INTO tools (id,name,description,source,parametersSchema,kind,projectId,ref,runtimeName,status) VALUES ('c','other','C','custom','{}','custom','p1','tool:c','same','ready')`,
      ),
    ).rejects.toThrow();
    const traceColumns = (await dataSource.query(`PRAGMA table_info('custom_tool_execution_trace')`)) as Array<{ name: string }>;
    expect(traceColumns.map((column) => column.name)).toContain('source');
    expect(traceColumns.map((column) => column.name)).toContain('actor');
    await new CustomToolsMigrationSeed(dataSource).onModuleInit();
  });
});
