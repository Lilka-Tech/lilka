import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const AUTH_CONTEXT_PATH = resolve(__dirname, '../../../../../src/client/lilka/contexts/AuthContext.tsx');
const LOGIN_PAGE_PATH = resolve(__dirname, '../../../../../src/client/lilka/features/account/LoginPage.tsx');
const SERVICE_PATH = resolve(__dirname, '../../../../../src/client/lilka/service/index.tsx');

const authSource = readFileSync(AUTH_CONTEXT_PATH, 'utf-8');
const loginSource = readFileSync(LOGIN_PAGE_PATH, 'utf-8');
const serviceSource = readFileSync(SERVICE_PATH, 'utf-8');

describe('Google Desktop Behavior (AuthContext)', () => {
  describe('Requirement: Google auth is enabled via client ID env', () => {
    it('reads VITE_GOOGLE_CLIENT_ID from env', () => {
      expect(authSource).toMatch(/VITE_GOOGLE_CLIENT_ID/);
    });

    it('computes isAuthEnabled based on Google client ID', () => {
      expect(authSource).toMatch(/isAuthEnabled.*=.*Boolean\(GOOGLE_CLIENT_ID\)/);
    });

    it('treats mock users as local-only sessions even when Google auth is enabled', () => {
      expect(authSource).toMatch(/'provider'\s+in\s+user/);
      expect(authSource).toMatch(/readMockUser/);
    });
  });

  describe('Requirement: session uses Lilka access token with refresh support', () => {
    it('exchanges Google credential for API session', () => {
      expect(authSource).toContain('authRouter.signInWithGoogle');
      expect(authSource).toContain('buildApiAuthSession');
    });

    it('refreshes expired access tokens via refreshSession', () => {
      expect(authSource).toContain('authRouter.refreshSession');
      expect(authSource).toMatch(/isAccessTokenExpired/);
    });

    it('clears API session on logout and revokes refresh token', () => {
      expect(authSource).toContain('authRouter.signOut');
      expect(authSource).toContain('clearApiAuthSession');
    });
  });

  describe('Requirement: LoginPage uses Google button instead of redirect flow', () => {
    it('uses GoogleLogin component for real auth', () => {
      expect(loginSource).toContain('GoogleLogin');
    });

    it('does not use Auth0 redirect helpers', () => {
      expect(loginSource).not.toContain('loginWithRedirect');
      expect(loginSource).not.toContain('handleRedirectCallback');
    });
  });

  describe('Requirement: auth mutations do not send stale bearer tokens', () => {
    it('skips Authorization header for public auth router operations', () => {
      expect(serviceSource).toContain('authRouter.signInWithGoogle');
      expect(serviceSource).toContain('authRouter.refreshSession');
      expect(serviceSource).toMatch(/PUBLIC_API_AUTH_OPERATIONS/);
    });
  });
});
