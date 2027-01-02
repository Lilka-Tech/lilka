import { describe, expect, it } from 'bun:test';
import { createAutofillController, verifyExpectedOrigin } from '@/client/lilka/electron/work-browser-autofill-ipc';
import { VaultProviderRegistry } from '@/shared/vault-providers/vault-provider.registry';
import type { WebLoginCandidate } from '@/shared/vault-providers/vault-provider.types';

describe('work-browser-autofill-ipc', () => {
  it('verifies expected origin strictly', () => {
    expect(verifyExpectedOrigin('https://github.com/login', 'https://github.com')).toBe(true);
    expect(verifyExpectedOrigin('https://evil.com/phish', 'https://github.com')).toBe(false);
    expect(verifyExpectedOrigin('about:blank', 'https://github.com')).toBe(false);
  });

  it('caches metadata only, enforces expectedOrigin on fill, creates logins via stdin, and clears cache on lock', async () => {
    let currentUrl = 'https://github.com/login';
    const sentMessages: Array<{ channel: string; payload: unknown }> = [];
    let listCalls = 0;

    const opHandlers: Record<string, (opts?: { stdin?: string }) => { exitCode: number; stdout: string; stderr: string }> = {
      'item:list': () => {
        listCalls += 1;
        return {
          exitCode: 0,
          stdout: JSON.stringify([
            {
              id: 'gh-1',
              title: 'GitHub',
              additional_information: 'octocat',
              urls: [{ href: 'https://github.com' }],
              vault: { id: 'v1', name: 'Personal' },
            },
          ]),
          stderr: '',
        };
      },
      'vault:list': () => ({ exitCode: 0, stdout: JSON.stringify([{ id: 'v1', name: 'Personal' }]), stderr: '' }),
      'item:get': () => ({
        exitCode: 0,
        stdout: JSON.stringify({
          id: 'gh-1',
          fields: [
            { id: 'username', purpose: 'USERNAME', value: 'octocat' },
            { id: 'password', purpose: 'PASSWORD', value: 'gh-super-secret' },
            { id: 'otp', type: 'OTP', totp: '654321' },
          ],
        }),
        stderr: '',
      }),
      'item:create': (opts) => {
        const body = JSON.parse(opts?.stdin ?? '{}');
        return {
          exitCode: 0,
          stdout: JSON.stringify({ id: 'new-login-1', title: body.title, vault: { id: 'v1', name: 'Personal' }, urls: body.urls }),
          stderr: '',
        };
      },
    };

    const registry = new VaultProviderRegistry(
      {
        default_browser_provider: '1password',
        providers: [{ id: '1password', type: '1password_cli', enabled: true, label: '1Password', binary_path: '/bin/sh' }],
      },
      {
        runner: async (_bin, args, opts) => {
          const handler = opHandlers[`${args[0]}:${args[1]}`];
          if (!handler) throw new Error(`Unexpected op command: ${args.join(' ')}`);
          return handler(opts);
        },
      },
    );

    const copied: string[] = [];
    const controller = createAutofillController({
      loadRegistry: () => registry,
      isProjectAutofillEnabled: () => true,
      resolveWebContents: () => ({
        getURL: () => currentUrl,
        isDestroyed: () => false,
        send: (channel: string, payload: unknown) => {
          sentMessages.push({ channel, payload });
        },
      }),
      copyToClipboard: (value) => copied.push(value),
    });

    expect(controller.getStatus('proj-1').unlocked).toBe(false);
    expect(controller.listForUrl('proj-1', currentUrl).unlocked).toBe(false);

    const unlocked = await controller.unlock('proj-1', currentUrl);
    expect(unlocked.unlocked).toBe(true);
    expect(listCalls).toBe(1);
    expect(unlocked.candidates).toHaveLength(1);
    expect('password' in (unlocked.candidates[0] as WebLoginCandidate)).toBe(false);

    // Fill sends credentials directly to guest WebContents
    const fillResult = await controller.fill({
      projectId: 'proj-1',
      tabId: 'tab-1',
      expectedOrigin: 'https://github.com',
      fieldToken: 'af-1',
      itemId: 'gh-1',
      vaultId: 'v1',
    });
    expect(fillResult).toEqual({ ok: true, hasTotp: true });
    expect(sentMessages[0]).toEqual({
      channel: 'work-browser-autofill-apply',
      payload: { fieldToken: 'af-1', username: 'octocat', password: 'gh-super-secret', fillConfirm: false },
    });

    // Origin mismatch must fail closed without sending credentials
    currentUrl = 'https://attacker.example/login';
    await expect(
      controller.fill({
        projectId: 'proj-1',
        tabId: 'tab-1',
        expectedOrigin: 'https://github.com',
        fieldToken: 'af-2',
        itemId: 'gh-1',
      }),
    ).rejects.toThrow(/origin changed/i);

    // Create and fill on matching origin
    currentUrl = 'https://newapp.example/signup';
    const created = await controller.createAndFill({
      projectId: 'proj-1',
      tabId: 'tab-1',
      expectedOrigin: 'https://newapp.example',
      fieldToken: 'af-3',
      title: 'newapp.example',
      url: currentUrl,
      username: 'dev@newapp.example',
      password: 'BrandNewPassword!1',
      vaultId: 'v1',
    });
    expect(created.ok).toBe(true);
    expect(sentMessages[1]).toEqual({
      channel: 'work-browser-autofill-apply',
      payload: { fieldToken: 'af-3', username: 'dev@newapp.example', password: 'BrandNewPassword!1', fillConfirm: true },
    });

    // OTP copy works in main process
    expect(await controller.copyTotp({ itemId: 'gh-1', vaultId: 'v1' })).toEqual({ ok: true });
    expect(copied).toEqual(['654321']);

    // Locking clears cached metadata
    controller.lock();
    expect(controller.getStatus('proj-1').unlocked).toBe(false);
    expect(controller.listForUrl('proj-1', 'https://github.com').candidates).toEqual([]);
  });
});
