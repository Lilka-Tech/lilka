import type { CSSProperties, FormEvent } from 'react';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Button } from '@/client/lilka/components/atoms/Button';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { consumeLoginReturnPath } from '@/client/lilka/features/account/login-return-path';
import { LoginPageSignInForm, validateMockSignIn } from '@/client/lilka/features/account/SignInPanel';
import { t as uiText } from '@/client/lilka/i18n';

const pageStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  background: 'var(--lk-bg)',
};

const cardStyle: CSSProperties = {
  width: 'min(420px, 100%)',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-md)',
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-2)',
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

export function LoginPage() {
  const navigate = useNavigate();
  const { isAuthenticated, isAuthEnabled, completeGoogleLogin, mockLogin } = useAuth();
  const [mockValues, setMockValues] = useState({ name: 'Caleul', email: 'caleul@lilka.local', password: 'demo1234' });
  const [error, setError] = useState<string | null>(null);
  const [postLoginPath] = useState(() => consumeLoginReturnPath() ?? '/projects');

  if (isAuthenticated) {
    return <Navigate to={postLoginPath} replace />;
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isAuthEnabled) return;
    const validationError = validateMockSignIn(mockValues);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    mockLogin({ name: mockValues.name.trim(), email: mockValues.email.trim() });
    navigate(postLoginPath);
  };

  const Wrapper = isAuthEnabled ? 'div' : 'form';

  return (
    <div style={pageStyle}>
      <Wrapper style={cardStyle} {...(!isAuthEnabled ? { onSubmit } : {})} aria-labelledby="login-title">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Icon name="User" size="md" style={{ width: 20, height: 20, color: 'var(--lk-accent)' }} />
          <div>
            <h1 id="login-title" style={{ margin: 0, fontSize: 18, fontWeight: 650, color: 'var(--lk-fg)' }}>
              {uiText('components.sign.in.to.lilka.375b93')}
            </h1>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--lk-fg-3)' }}>
              {isAuthEnabled
                ? uiText('account.use.your.google.account.to.access.the.remote.api.c8384d')
                : uiText('account.local.mock.authentication.configure.vite.google.client.id.for.97a907')}
            </p>
          </div>
        </div>

        <LoginPageSignInForm
          mockValues={mockValues}
          onMockChange={(patch) => setMockValues((current) => ({ ...current, ...patch }))}
          error={error}
          onError={setError}
          onGoogleCredential={async (credential) => {
            try {
              await completeGoogleLogin(credential);
              navigate(postLoginPath);
            } catch (err) {
              setError(err instanceof Error ? err.message : uiText('account.could.not.complete.google.sign.in.9441db'));
            }
          }}
        />
        <Button type="button" onClick={() => navigate(postLoginPath, { replace: true })}>
          {uiText('account.continueWithoutAccount')}
        </Button>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('account.localWithoutAccount')}</p>
      </Wrapper>
    </div>
  );
}
