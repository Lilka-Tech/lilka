import { describe, expect, it } from 'bun:test';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CustomToolRouter } from '@/server/lilka/tools/inbound/routers/custom-tool.router';

describe('custom tool transport errors', () => {
  for (const [ErrorType, code] of [
    [BadRequestException, 'BAD_REQUEST'],
    [ConflictException, 'CONFLICT'],
    [NotFoundException, 'NOT_FOUND'],
    [ForbiddenException, 'FORBIDDEN'],
  ] as const) {
    it(`preserves ${code} and actionable reason for tool/pack operations`, async () => {
      const fail = async () => {
        throw new ErrorType('Owned explicit reason');
      };
      const router = new CustomToolRouter({ remove: fail, removePack: fail, saveTool: fail, savePack: fail } as never, {} as never);
      for (const call of [
        () => router.remove({ projectId: 'p', toolRef: 't', force: false }),
        () => router.removePack({ projectId: 'p', packRef: 'p', force: false }),
        () => router.saveTool({ projectId: 'p', artifact: {}, approve: false }),
        () => router.savePack({ projectId: 'p', artifact: {} }),
      ]) {
        await expect(call()).rejects.toMatchObject({ code, message: 'Owned explicit reason' });
      }
    });
  }
});
