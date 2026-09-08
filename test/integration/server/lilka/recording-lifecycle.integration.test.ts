import { afterAll, beforeAll, describe, expect, it, spyOn } from 'bun:test';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { DataSource } from 'typeorm';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { RecordingRepository } from '@/server/lilka/recordings/domain/repositories/recording.repository';
import { assertRecordingPath } from '@/server/lilka/recordings/domain/services/recording-storage';
import { DeleteRecordingUseCase } from '@/server/lilka/recordings/domain/use-cases/delete-recording.use-case';

let root: string, db: DataSource, repository: RecordingRepository, home: ReturnType<typeof spyOn>;
const A = crypto.randomUUID(),
  B = crypto.randomUUID();
beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-recording-lifecycle-'));
  home = spyOn(os, 'homedir').mockReturnValue(root);
  db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [RecordingEntity], synchronize: true }).initialize();
  repository = new RecordingRepository(db.getRepository(RecordingEntity));
});
afterAll(async () => {
  await db?.destroy();
  home?.mockRestore();
  await fs.rm(root, { recursive: true, force: true });
});
describe('recording database and filesystem lifecycle', () => {
  it('preserves row and content on foreign scope, SQL failure, directory and symlink; successful retry leaves no backup', async () => {
    const filename = `${crypto.randomUUID()}.webm`;
    const file = await assertRecordingPath(A, filename),
      otherFile = await assertRecordingPath(B, filename);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.mkdir(path.dirname(otherFile), { recursive: true });
    await fs.writeFile(file, 'owned original');
    await fs.writeFile(otherFile, 'other project');
    const recording = await repository.create({ projectId: A, filename, name: 'Owned', durationMs: 1000, fileSize: 14 });
    const other = await repository.create({ projectId: B, filename, name: 'Other', durationMs: 1000, fileSize: 13 });
    const deletion = new DeleteRecordingUseCase(repository);
    await expect(deletion.execute(recording.id, B)).rejects.toThrow('outro projeto');
    expect(await fs.readFile(file, 'utf8')).toBe('owned original');
    await db.query("CREATE TRIGGER fail_recording_delete BEFORE DELETE ON recording_entity BEGIN SELECT RAISE(ABORT, 'owned SQL failure'); END");
    await expect(deletion.execute(recording.id, A)).rejects.toThrow('owned SQL failure');
    expect(await repository.findById(recording.id)).not.toBeNull();
    expect(await fs.readFile(file, 'utf8')).toBe('owned original');
    expect(await fs.readdir(path.dirname(file))).toEqual([filename]);
    await db.query('DROP TRIGGER fail_recording_delete');
    await fs.unlink(file);
    await fs.mkdir(file);
    await fs.writeFile(path.join(file, 'sentinel'), 'owned');
    await expect(deletion.execute(recording.id, A)).rejects.toThrow('arquivo regular');
    expect(await repository.findById(recording.id)).not.toBeNull();
    await fs.rm(file, { recursive: true });
    await fs.symlink(otherFile, file);
    await expect(deletion.execute(recording.id, A)).rejects.toThrow('arquivo regular');
    expect(await fs.readFile(otherFile, 'utf8')).toBe('other project');
    await fs.unlink(file);
    await fs.writeFile(file, 'owned original');
    await deletion.execute(recording.id, A);
    expect(await repository.findById(recording.id)).toBeNull();
    expect(await fs.readdir(path.dirname(file))).toEqual([]);
    expect(await repository.findById(other.id)).not.toBeNull();
    expect(await fs.readFile(otherFile, 'utf8')).toBe('other project');
  });
  it('rejects legacy traversal and symlinked project directories before commit', async () => {
    await expect(assertRecordingPath('../outside', 'x.webm')).rejects.toThrow('Projeto');
    await expect(assertRecordingPath(A, '../outside.webm')).rejects.toThrow('arquivo');
    const project = crypto.randomUUID();
    const target = path.join(root, 'outside');
    await fs.mkdir(target);
    await fs.symlink(target, path.join(root, '.lilka', 'recordings', project));
    await expect(assertRecordingPath(project, 'x.webm')).rejects.toThrow('links simbólicos');
    expect(await fs.readdir(target)).toEqual([]);
  });
});
