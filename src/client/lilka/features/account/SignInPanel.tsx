import { GoogleLogin } from '@react-oauth/google';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t as uiText } from '@/client/lilka/i18n';
import { DesktopSignInError } from './desktop-google-sign-in';

const dividerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  color: 'var(--lk-fg-4)',
  fontSize: 11,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
};

const dividerLineStyle: CSSProperties = {
  flex: 1,
  height: 1,
  background: 'var(--lk-border)',
};

export function SignInDivider({ label }: { label?: string }) {
  return (
    <div style={dividerStyle} aria-hidden="true">
      <span style={dividerLineStyle} />
      <span>{label ?? uiText('components.local.development.1b8b92')}</span>
      <span style={dividerLineStyle} />
    </div>
  );
}

export function GoogleSignInButton({
  onSuccess,
  onError,
  width,
}: {
  onSuccess: (credential: string) => void | Promise<void>;
  onError: () => void;
  width?: number | string;
}) {
  const auth = useAuth();
  const [desktopError, setDesktopError] = useState<string | null>(null);
  if (!auth.isAuthEnabled) return null;
  if (window.electronAPI?.isElectron) {
    return (
      <div style={{ display: 'grid', gap: 10, minWidth: 0 }}>
        <Button
          disabled={auth.desktopSignInPending}
          onClick={() => {
            setDesktopError(null);
            void auth.startDesktopGoogleLogin().catch((error: unknown) => {
              setDesktopError(
                error instanceof DesktopSignInError && error.reason === 'expired'
                  ? uiText('account.desktop.google.expired')
                  : uiText('account.desktop.google.failed'),
              );
              onError();
            });
          }}
        >
          {auth.desktopSignInPending ? uiText('account.desktop.google.waiting') : uiText('account.desktop.google.continue')}
        </Button>
        {auth.desktopSignInPending ? (
          <>
            <p role="status" style={{ margin: 0, lineHeight: 1.5 }}>
              {uiText('account.desktop.google.help')}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {auth.desktopSignInUrl ? (
                <Button
                  onClick={() => {
                    const url = auth.desktopSignInUrl;
                    const open = window.electronAPI?.openExternal;
                    if (url && open)
                      void open(url)
                        .then((result) => {
                          if (!result.success) setDesktopError(uiText('account.desktop.google.failed'));
                        })
                        .catch(() => setDesktopError(uiText('account.desktop.google.failed')));
                  }}
                >
                  {uiText('account.desktop.google.reopen')}
                </Button>
              ) : null}
              <Button onClick={auth.cancelDesktopGoogleLogin}>{uiText('remote.secrets.cancel')}</Button>
            </div>
          </>
        ) : null}
        {desktopError ? <p role="alert">{desktopError}</p> : null}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', justifyContent: 'stretch', width: '100%' }}>
      <GoogleLogin
        onSuccess={async (response) => {
          if (!response.credential) {
            onError();
            return;
          }
          await onSuccess(response.credential);
        }}
        onError={onError}
        useOneTap={false}
        theme="outline"
        size="large"
        text="continue_with"
        shape="rectangular"
        width={width ?? '100%'}
      />
    </div>
  );
}

export type MockSignInValues = {
  name: string;
  email: string;
  password: string;
};

export function MockSignInFields({
  values,
  onChange,
  stack = false,
}: {
  values: MockSignInValues;
  onChange: (patch: Partial<MockSignInValues>) => void;
  stack?: boolean;
}) {
  const fields = (
    <>
      <input
        className={INPUT_CLASS}
        aria-label={uiText('account.name.13030d')}
        placeholder={uiText('account.name.13030d')}
        value={values.name}
        onChange={(event) => onChange({ name: event.target.value })}
        autoComplete="name"
      />
      <input
        className={INPUT_CLASS}
        aria-label={uiText('components.email.0d01e2')}
        type="email"
        placeholder={uiText('components.email.0d01e2')}
        value={values.email}
        onChange={(event) => onChange({ email: event.target.value })}
        autoComplete="email"
      />
      <input
        className={INPUT_CLASS}
        aria-label={uiText('account.password.mock.5248f3')}
        type="password"
        placeholder={uiText('account.password.mock.5248f3')}
        value={values.password}
        onChange={(event) => onChange({ password: event.target.value })}
        autoComplete="current-password"
      />
    </>
  );

  if (stack) {
    return <div className="lk-input-stack">{fields}</div>;
  }

  return <div style={{ display: 'grid', gap: 10 }}>{fields}</div>;
}

/** Renders fields as separate labeled rows (login page). */
export function MockSignInFormFields({ values, onChange }: { values: MockSignInValues; onChange: (patch: Partial<MockSignInValues>) => void }) {
  const fieldStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  };
  const labelStyle: CSSProperties = {
    fontSize: 12,
    fontWeight: 600,
    color: 'var(--lk-fg-2)',
  };

  return (
    <>
      <div style={fieldStyle}>
        <label htmlFor="login-name" style={labelStyle}>
          {uiText('account.name.13030d')}
        </label>
        <input id="login-name" className={INPUT_CLASS} value={values.name} onChange={(event) => onChange({ name: event.target.value })} autoComplete="name" />
      </div>
      <div style={fieldStyle}>
        <label htmlFor="login-email" style={labelStyle}>
          {uiText('components.email.0d01e2')}
        </label>
        <input
          id="login-email"
          className={INPUT_CLASS}
          type="email"
          value={values.email}
          onChange={(event) => onChange({ email: event.target.value })}
          autoComplete="email"
        />
      </div>
      <div style={fieldStyle}>
        <label htmlFor="login-password" style={labelStyle}>
          {uiText('account.password.mock.5248f3')}
        </label>
        <input
          id="login-password"
          className={INPUT_CLASS}
          type="password"
          value={values.password}
          onChange={(event) => onChange({ password: event.target.value })}
          autoComplete="current-password"
        />
      </div>
    </>
  );
}

export function validateMockSignIn(values: MockSignInValues): string | null {
  if (!values.name.trim() || !values.email.trim()) {
    return uiText('account.enter.your.name.and.email.to.continue.d52462');
  }
  if (values.password.trim().length < 4) {
    return uiText('account.use.a.mock.password.with.at.least.4.characters.b0839c');
  }
  return null;
}

export function AccountSignInSection({
  error,
  onError,
  onGoogleCredential,
  onMockSubmit,
  mockValues,
  onMockChange,
  footer,
}: {
  error?: string | null;
  onError: (message: string | null) => void;
  onGoogleCredential: (credential: string) => void | Promise<void>;
  onMockSubmit: () => void;
  mockValues: MockSignInValues;
  onMockChange: (patch: Partial<MockSignInValues>) => void;
  footer?: ReactNode;
}) {
  const { isAuthEnabled } = useAuth();

  return (
    <div style={{ display: 'grid', gap: 12, width: '100%', minWidth: 0 }}>
      {isAuthEnabled ? (
        <>
          <p
            style={{
              margin: 0,
              fontSize: 12.5,
              lineHeight: 1.5,
              color: 'var(--lk-fg-2)',
            }}
          >
            {uiText('account.use.your.google.account.to.access.the.remote.api.c8384d')}
          </p>
          <GoogleSignInButton
            width="100%"
            onSuccess={async (credential) => {
              onError(null);
              await onGoogleCredential(credential);
            }}
            onError={() => onError(uiText('account.google.sign.in.was.cancelled.or.is.unavailable.e9d43f'))}
          />
        </>
      ) : (
        <>
          <strong style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('components.sign.in.local.mock.2124e4')}</strong>
          <p
            style={{
              margin: 0,
              fontSize: 11.5,
              lineHeight: 1.5,
              color: 'var(--lk-fg-3)',
            }}
          >
            {uiText('account.local.mock.authentication.configure.vite.google.client.id.for.97a907')}
          </p>
          <MockSignInFields values={mockValues} onChange={onMockChange} stack />
          <div>
            {footer ?? (
              <Button variant="primary" onClick={onMockSubmit}>
                {uiText('account.sign.in.with.email.7889d4')}
              </Button>
            )}
          </div>
        </>
      )}
      {error ? (
        <p
          role="alert"
          style={{
            margin: 0,
            fontSize: 12,
            color: 'var(--lk-danger, #c53030)',
          }}
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function LoginPageSignInForm({
  mockValues,
  onMockChange,
  error,
  onError,
  onGoogleCredential,
}: {
  mockValues: MockSignInValues;
  onMockChange: (patch: Partial<MockSignInValues>) => void;
  error: string | null;
  onError: (message: string | null) => void;
  onGoogleCredential: (credential: string) => void | Promise<void>;
}) {
  const { isAuthEnabled } = useAuth();

  return (
    <>
      {isAuthEnabled ? (
        <>
          <GoogleSignInButton
            width="100%"
            onSuccess={async (credential) => {
              onError(null);
              await onGoogleCredential(credential);
            }}
            onError={() => onError(uiText('account.google.sign.in.was.cancelled.or.is.unavailable.e9d43f'))}
          />
        </>
      ) : (
        <>
          <MockSignInFormFields values={mockValues} onChange={onMockChange} />
          <Button type="submit" variant="primary" style={{ width: '100%' }}>
            {uiText('account.sign.in.with.email.7889d4')}
          </Button>
        </>
      )}
      {error ? (
        <p
          role="alert"
          style={{
            margin: 0,
            fontSize: 12,
            color: 'var(--lk-danger, #c53030)',
          }}
        >
          {error}
        </p>
      ) : null}
    </>
  );
}
