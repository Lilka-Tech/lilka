import { expect, it } from 'bun:test';
import { nativeBackgroundCopy } from '@/client/lilka/features/appearance/native-background-copy';
import { providerDiagnosticCopy } from '@/client/lilka/features/console/views/SettingsView/tabs/provider-diagnostic-copy';
import { BUILTIN_BACKGROUND_PRESETS } from '@/server/lilka/appearance-backgrounds/outbound/seed/appearance-background.seed';

it('localizes every native background without changing persisted identity or custom metadata', () => {
  for (const preset of BUILTIN_BACKGROUND_PRESETS) {
    const item = { name: preset.name, description: preset.description, isBuiltin: true };
    const before = JSON.stringify(item);
    const expected = preset.name.includes('(React Bits)') ? 'Fundo decorativo estático nas cores do tema.' : preset.description;
    expect(nativeBackgroundCopy(item, 'pt').description).toBe(expected);
    expect(nativeBackgroundCopy(item, 'en').description).not.toBe(preset.description);
    expect(nativeBackgroundCopy(item, 'es').description).not.toBe(preset.description);
    expect(JSON.stringify(item)).toBe(before);
    expect(nativeBackgroundCopy({ ...item, isBuiltin: false }, 'en')).toEqual({ name: item.name, description: item.description });
  }
});
it('translates product provider diagnostics while preserving external diagnostics and identifiers', () => {
  const text = 'Serviço indisponível: não foi possível conectar ao provider. Verifique o endereço e se o serviço está iniciado.';
  expect(providerDiagnosticCopy(text, 'en')).toBe('Provider unavailable. Check its address and whether the service is running.');
  expect(providerDiagnosticCopy('PROVIDER_SERVICE_UNAVAILABLE', 'es')).toContain('Proveedor no disponible');
  expect(providerDiagnosticCopy('Vendor error: CUSTOM_42', 'pt')).toBe('Vendor error: CUSTOM_42');
});
