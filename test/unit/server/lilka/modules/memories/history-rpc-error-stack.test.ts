import { expect, it } from 'bun:test';
import { publicRpcErrorData } from '@/server/shared/helpers/public-rpc-error-data';

it('omits private stack data while retaining public error classification', () => {
  const input = { code: 'NOT_FOUND', httpStatus: 404, path: 'historyRouter.executionJournal', stack: 'private diagnostic /Users/private/history/file' };
  expect(publicRpcErrorData(input)).toEqual({ code: 'NOT_FOUND', httpStatus: 404, path: 'historyRouter.executionJournal' });
  expect(JSON.stringify(publicRpcErrorData(input))).not.toContain('private');
  expect(input.stack).toContain('private diagnostic');
  expect(publicRpcErrorData({ stack: undefined })).toEqual({});
});
