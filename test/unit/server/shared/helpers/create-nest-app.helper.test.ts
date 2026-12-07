import { describe, expect, it, mock } from 'bun:test';
import { type CreateNestAppCorsOptions, CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';

type EnableCors = (options: Record<string, unknown>) => void;

function configure(option: CreateNestAppCorsOptions | false | undefined): ReturnType<typeof mock<EnableCors>> {
  const enableCors = mock<EnableCors>(() => {});
  const helper = CreateNestAppHelper as unknown as { configureCors: (app: unknown, option: CreateNestAppCorsOptions | false | undefined) => void };
  helper.configureCors({ enableCors }, option);
  return enableCors;
}

describe('CreateNestAppHelper.configureCors', () => {
  it('skips CORS entirely when disabled', () => {
    expect(configure(false)).not.toHaveBeenCalled();
  });

  it('reflects the origin without credentials by default', () => {
    expect(configure(undefined)).toHaveBeenCalledWith({
      origin: true,
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
      credentials: false,
    });
  });

  it('honors an explicit origin policy and credential flag', () => {
    const origin = () => true;
    expect(configure({ origin, credentials: true })).toHaveBeenCalledWith({
      origin,
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
      credentials: true,
    });
  });
});
