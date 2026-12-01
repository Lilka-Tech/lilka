import { UI_LANGUAGE, type UiLanguage } from '@/client/lilka/i18n';

/** Only product-owned diagnostics are translated. Vendor/user text is preserved. */
const diagnostics = [
  [
    'PROVIDER_RESPONSE_INVALID',
    'Resposta inválida: o endpoint retornou conteúdo que não é JSON válido.',
    'Invalid response: the endpoint did not return valid JSON.',
    'Respuesta inválida: el endpoint no devolvió JSON válido.',
  ],
  [
    'PROVIDER_REQUEST_TIMEOUT',
    'Tempo limite ao acessar o provider. Verifique o serviço e tente novamente.',
    'Provider request timed out. Check the service and retry.',
    'La solicitud al proveedor agotó el tiempo de espera. Revise el servicio e inténtelo de nuevo.',
  ],
  [
    'PROVIDER_SERVICE_UNAVAILABLE',
    'Serviço indisponível: não foi possível conectar ao provider. Verifique o endereço e se o serviço está iniciado.',
    'Provider unavailable. Check its address and whether the service is running.',
    'Proveedor no disponible. Revise la dirección y compruebe que el servicio esté iniciado.',
  ],
] as const;
export function providerDiagnosticCopy(message: string, language: UiLanguage = UI_LANGUAGE): string {
  const row = diagnostics.find((values) => values.some((value) => value === message));
  return row ? row[language === 'pt' ? 1 : language === 'es' ? 3 : 2] : message;
}
