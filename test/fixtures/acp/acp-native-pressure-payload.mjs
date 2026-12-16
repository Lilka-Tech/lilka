export const NATIVE_PRESSURE_PROFILES = Object.freeze(['required-4k', 'legacy-64-repetitions']);
/** Whole Unicode units plus ASCII padding; never slice a UTF-8 code point. */
export function nativePressureOutput(index, { profile = 'required-4k' } = {}) {
  if (!Number.isInteger(index) || index < 0 || index >= 2000 || !NATIVE_PRESSURE_PROFILES.includes(profile)) throw Error('NATIVE_PRESSURE_PAYLOAD_INVALID');
  const prefix = `NATIVE_RESULT_${index}_`,
    unit = 'π🙂漢字';
  if (profile === 'legacy-64-repetitions') return prefix + unit.repeat(64);
  const remaining = 4096 - Buffer.byteLength(prefix),
    unitBytes = Buffer.byteLength(unit);
  return prefix + unit.repeat(Math.floor(remaining / unitBytes)) + 'x'.repeat(remaining % unitBytes);
}
