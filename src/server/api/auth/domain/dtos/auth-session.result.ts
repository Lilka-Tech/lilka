export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
  user: {
    sub: string;
    name: string;
    email: string;
    picture: string | null;
  };
}
