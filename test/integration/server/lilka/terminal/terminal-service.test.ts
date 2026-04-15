import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { TerminalService } from '@/server/lilka/terminal/domain/services/terminal.service';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

describe('TerminalService', () => {
  let service: TerminalService;

  beforeEach(() => {
    service = new TerminalService(createPinoLoggerMock() as any);
  });

  afterEach(() => {
    service.destroyAll();
  });

  it('should create a terminal session', () => {
    const session = service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    expect(session.id).toBeDefined();
    expect(session.cols).toBe(80);
    expect(session.rows).toBe(24);
  });

  it('should list active sessions', () => {
    service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    service.create({ cols: 120, rows: 40, cwd: '/tmp' });
    const sessions = service.list();
    expect(sessions).toHaveLength(2);
  });

  it('should destroy a session', () => {
    const session = service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    service.destroy(session.id);
    const sessions = service.list();
    expect(sessions).toHaveLength(0);
  });

  it('should write to a terminal and receive output', async () => {
    const session = service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const output: string[] = [];
    service.onData(session.id, (data) => output.push(data));
    service.write(session.id, 'echo hello\r');
    await new Promise((resolve) => setTimeout(resolve, 500));
    const joined = output.join('');
    expect(joined).toContain('hello');
  });

  it('should resize a terminal', () => {
    const session = service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    service.resize(session.id, { cols: 120, rows: 40 });
    const updated = service.get(session.id);
    expect(updated?.cols).toBe(120);
    expect(updated?.rows).toBe(40);
  });
});
