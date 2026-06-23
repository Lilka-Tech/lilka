import { describe, expect, test } from 'bun:test';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';

describe('RecordingEntity', () => {
  test('should instantiate with all fields', () => {
    const entity = Object.assign(new RecordingEntity(), {
      id: 'rec-1',
      projectId: 'proj-1',
      name: 'My Recording',
      filename: 'abc.webm',
      durationMs: 5000,
      fileSize: 1024,
      sources: [{ type: 'display', label: 'Screen' }],
      createdAt: new Date(),
    });

    expect(entity.id).toBe('rec-1');
    expect(entity.name).toBe('My Recording');
    expect(entity.durationMs).toBe(5000);
    expect(entity.sources).toHaveLength(1);
    expect(entity.sources![0].type).toBe('display');
  });
});
