import { randomInt } from 'node:crypto';
import type { PasswordRecipe } from './vault-provider.types';

const UPPERCASE = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWERCASE = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*-_=+';

/** Generates a strong password using CSPRNG (`crypto.randomInt`) with guaranteed class coverage. */
export function generateStrongPassword(recipe: PasswordRecipe = {}): string {
  const length = Math.max(8, Math.min(64, Math.floor(recipe.length ?? 24)));
  const useUpper = recipe.uppercase !== false;
  const useLower = recipe.lowercase !== false;
  const useDigits = recipe.digits !== false;
  const useSymbols = recipe.symbols !== false;

  const classes: string[] = [];
  if (useUpper) classes.push(UPPERCASE);
  if (useLower) classes.push(LOWERCASE);
  if (useDigits) classes.push(DIGITS);
  if (useSymbols) classes.push(SYMBOLS);

  if (classes.length === 0) {
    classes.push(LOWERCASE, DIGITS);
  }

  const alphabet = classes.join('');
  const chars: string[] = [];

  for (const charset of classes) {
    if (chars.length < length) {
      chars.push(charset[randomInt(charset.length)]);
    }
  }
  while (chars.length < length) {
    chars.push(alphabet[randomInt(alphabet.length)]);
  }

  // Fisher-Yates shuffle using CSPRNG
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}
