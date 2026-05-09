export const BEARER_TOKEN_PREFIX = 'Bearer ';

export type RequestWithAuth = {
  headers: {
    authorization?: string;
  };
  sub?: string;
};
