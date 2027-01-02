import { describe, expect, it } from 'bun:test';
import {
  buildOpInjectTemplate,
  type CliProcessRunner,
  OnePasswordCliAdapter,
  parseOpInjectOutput,
} from '@/shared/vault-providers/adapters/onepassword-cli.adapter';

function makeAdapter(runner: CliProcessRunner, binaryPath: string | null = '/opt/homebrew/bin/op') {
  return new OnePasswordCliAdapter({ id: '1password', type: '1password_cli', enabled: true, label: '1Password' }, { runner, resolveBinary: () => binaryPath });
}

describe('OnePasswordCliAdapter', () => {
  it('reports not_installed when op binary is missing', async () => {
    const adapter = makeAdapter(async () => ({ exitCode: 0, stdout: '', stderr: '' }), null);
    const health = await adapter.probeHealth();
    expect(health.status).toBe('not_installed');
  });

  it('classifies desktop integration disabled and ready accounts without triggering Touch ID', async () => {
    const disabled = makeAdapter(async (_bin, args) => {
      if (args[0] === '--version') return { exitCode: 0, stdout: '2.39.0\n', stderr: '' };
      return { exitCode: 0, stdout: '[]', stderr: '' };
    });
    expect((await disabled.probeHealth()).status).toBe('desktop_integration_disabled');

    const ready = makeAdapter(async (_bin, args) => {
      if (args[0] === '--version') return { exitCode: 0, stdout: '2.39.0\n', stderr: '' };
      return {
        exitCode: 0,
        stdout: JSON.stringify([{ account_uuid: 'acc-1', email: 'me@company.com', shorthand: 'my' }]),
        stderr: '',
      };
    });
    const health = await ready.probeHealth();
    expect(health.status).toBe('ready');
    expect(health.version).toBe('2.39.0');
    expect(health.accounts?.[0]?.email).toBe('me@company.com');
  });

  it('builds and parses batched op inject templates preserving multiline values', () => {
    const nonce = 'abc123def456';
    const { template, keys } = buildOpInjectTemplate(
      {
        API_KEY: 'op://Team/API/credential',
        PRIVATE_KEY: 'op://Team/Cert/pem',
      },
      nonce,
    );
    expect(keys).toEqual(['API_KEY', 'PRIVATE_KEY']);
    expect(template).toContain('{{ op://Team/API/credential }}');

    const output = template.replace('{{ op://Team/API/credential }}', 'sk-test-123').replace('{{ op://Team/Cert/pem }}', 'LINE1\nLINE2\nLINE3');
    expect(parseOpInjectOutput(output, keys, nonce)).toEqual({
      API_KEY: 'sk-test-123',
      PRIVATE_KEY: 'LINE1\nLINE2\nLINE3',
    });
  });

  it('resolves references in a single op inject call', async () => {
    let calls = 0;
    const adapter = makeAdapter(async (_bin, args, opts) => {
      calls += 1;
      expect(args[0]).toBe('inject');
      const stdin = opts?.stdin ?? '';
      return {
        exitCode: 0,
        stdout: stdin.replace('{{ op://Team/App/A }}', 'val-a').replace('{{ op://Team/App/B }}', 'val-b'),
        stderr: '',
      };
    });
    const resolved = await adapter.resolveReferences({ A: 'op://Team/App/A', B: 'op://Team/App/B' });
    expect(calls).toBe(1);
    expect(resolved).toEqual({ A: 'val-a', B: 'val-b' });
  });

  it('passes secrets via stdin JSON in createLogin and never in argv', async () => {
    let capturedArgs: string[] = [];
    let capturedStdin = '';
    const adapter = makeAdapter(async (_bin, args, opts) => {
      capturedArgs = args;
      capturedStdin = opts?.stdin ?? '';
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          id: 'item-42',
          title: 'example.com',
          vault: { id: 'v1', name: 'Personal' },
          urls: [{ primary: true, href: 'https://example.com/signup' }],
        }),
        stderr: '',
      };
    });
    const superSecret = 'My$uperSecret!2026';
    const created = await adapter.createLogin({
      title: 'example.com',
      url: 'https://example.com/signup',
      username: 'user@example.com',
      password: superSecret,
      vaultId: 'v1',
    });
    expect(capturedArgs.join(' ')).not.toContain(superSecret);
    expect(capturedArgs).toContain('-');
    expect(JSON.parse(capturedStdin).fields).toEqual([
      { id: 'username', type: 'STRING', purpose: 'USERNAME', label: 'username', value: 'user@example.com' },
      { id: 'password', type: 'CONCEALED', purpose: 'PASSWORD', label: 'password', value: superSecret },
    ]);
    expect(created.id).toBe('item-42');
    expect(created.username).toBe('user@example.com');
  });

  it('refuses to overwrite an existing item containing a PASSKEY during upsertSecret', async () => {
    const adapter = makeAdapter(async (_bin, args) => {
      if (args[1] === 'get') {
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            id: 'item-pk',
            title: 'GitHub',
            vault: { id: 'v1', name: 'Personal' },
            fields: [{ id: 'pk', type: 'PASSKEY', label: 'passkey' }],
          }),
          stderr: '',
        };
      }
      throw new Error('item edit must not be invoked when passkey exists');
    });
    await expect(adapter.upsertSecret({ vaultId: 'v1', itemId: 'item-pk', fieldLabel: 'TOKEN', value: 'secret-val' })).rejects.toThrow(/passkey/i);
  });

  it('lists login metadata without passwords and extracts credentials + totp on getLoginCredentials', async () => {
    const adapter = makeAdapter(async (_bin, args) => {
      if (args[1] === 'list') {
        return {
          exitCode: 0,
          stdout: JSON.stringify([
            {
              id: 'log-1',
              title: 'GitHub',
              additional_information: 'octocat',
              urls: [{ href: 'https://github.com' }],
              vault: { id: 'v1', name: 'Work' },
            },
          ]),
          stderr: '',
        };
      }
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          id: 'log-1',
          fields: [
            { id: 'username', purpose: 'USERNAME', value: 'octocat' },
            { id: 'password', purpose: 'PASSWORD', value: 's3cr3t' },
            { id: 'otp', type: 'OTP', totp: '123456' },
          ],
        }),
        stderr: '',
      };
    });

    const list = await adapter.listLoginMetadata();
    expect(list).toHaveLength(1);
    expect('password' in list[0]).toBe(false);

    const creds = await adapter.getLoginCredentials('log-1', 'v1');
    expect(creds).toEqual({ itemId: 'log-1', username: 'octocat', password: 's3cr3t', totp: '123456' });
  });
});
