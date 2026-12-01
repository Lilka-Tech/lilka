const MAX_LOCAL_SECRET_NAME_LENGTH = 128;

export function normalizeLocalSecretName(raw: string): string {
  return raw.trim().slice(0, MAX_LOCAL_SECRET_NAME_LENGTH);
}

export function isValidLocalSecretName(name: string): boolean {
  const trimmed = name.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_LOCAL_SECRET_NAME_LENGTH &&
    ![...trimmed].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f)
  );
}
