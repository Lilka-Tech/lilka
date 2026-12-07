import { GoogleLogin } from '@react-oauth/google';
import { type ReactNode, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t as uiText } from '@/client/lilka/i18n';
import { DesktopSignInError } from './desktop-google-sign-in';
import styles from './SignInPanel.module.css';

export function SignInDivider({ label }: { label?: string }) {
  return (
    <div className={styles.divider} aria-hidden="true">
      <span className={styles.dividerLine} />
      <span>{label ?? uiText('components.local.development.1b8b92')}</span>
      <span className={styles.dividerLine} />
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
      <div className={styles.desktopStack}>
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
            <p role="status" className={styles.helpText}>
              {uiText('account.desktop.google.help')}
            </p>
            <div className={styles.buttonRow}>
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
    <div className={styles.googleWrap}>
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

  return <div className={styles.fieldsGrid}>{fields}</div>;
}

/** Renders fields as separate labeled rows (login page). */
export function MockSignInFormFields({ values, onChange }: { values: MockSignInValues; onChange: (patch: Partial<MockSignInValues>) => void }) {
  return (
    <>
      <div className={styles.field}>
        <label htmlFor="login-name" className={styles.fieldLabel}>
          {uiText('account.name.13030d')}
        </label>
        <input id="login-name" className={INPUT_CLASS} value={values.name} onChange={(event) => onChange({ name: event.target.value })} autoComplete="name" />
      </div>
      <div className={styles.field}>
        <label htmlFor="login-email" className={styles.fieldLabel}>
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
      <div className={styles.field}>
        <label htmlFor="login-password" className={styles.fieldLabel}>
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
    <div className={styles.sectionRoot}>
      {isAuthEnabled ? (
        <>
          <p className={styles.sectionHint}>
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
          <strong className={styles.mockTitle}>{uiText('components.sign.in.local.mock.2124e4')}</strong>
          <p className={styles.mockHint}>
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
          className={styles.errorText}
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
          <Button type="submit" variant="primary" className={styles.fullWidthButton}>
            {uiText('account.sign.in.with.email.7889d4')}
          </Button>
        </>
      )}
      {error ? (
        <p
          role="alert"
          className={styles.errorText}
        >
          {error}
        </p>
      ) : null}
    </>
  );
}
