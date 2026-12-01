export function redactRemoteAdministration(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactRemoteAdministration);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) =>
          !/^(secret|secretHash|previousSecretHash|value|plaintext|accessToken|refreshToken|authorization|apiKey|vaultRef|payload|canonicalInput|outcome|output|logs|snapshot|raw)$/i.test(
            key,
          ),
      )
      .map(([key, item]) => [key, redactRemoteAdministration(item)]),
  );
}
