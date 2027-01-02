import type { TextReplacement, VocabularyEntry } from '@/shared/models/ambient-capture.schema';

/**
 * Safe deterministic 0ms pre-cleanup pass:
 * 1. Removes unambiguous language-scoped hesitation fillers (never strips "um" in Portuguese).
 * 2. Applies vocabulary sounds-like corrections & exact term casing.
 * 3. Applies user-defined literal text replacements.
 */

const ENGLISH_FILLERS = /(?:^|(?<=[\s,.;:!?]))(?:uh|uhh|um|umm|erm|er)(?:,|\.\.\.|…)?\s+/gi;
const PORTUGUESE_FILLERS = /(?:^|(?<=[\s,.;:!?]))(?:ãh+|ééé+|hmm+|humm+)(?:,|\.\.\.|…)?\s+/gi;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function stripSafeFillers(text: string, language?: string | null): string {
  const lang = (language ?? '').trim().toLowerCase();
  let out = text;
  if (lang === 'en' || lang.startsWith('en-')) {
    out = out.replace(ENGLISH_FILLERS, '');
  } else {
    // Only strip unambiguous hesitation sounds when Portuguese or auto-detecting.
    out = out.replace(PORTUGUESE_FILLERS, '');
  }
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

function applyVocabularyEntry(text: string, entry: VocabularyEntry): string {
  const term = entry.term.trim();
  if (!term) return text;
  let out = text;
  for (const alias of entry.soundsLike ?? []) {
    const needle = alias.trim();
    if (needle) {
      out = out.replace(new RegExp(`\\b${escapeRegex(needle)}\\b`, 'gi'), term);
    }
  }
  return out.replace(new RegExp(`\\b${escapeRegex(term)}\\b`, 'gi'), term);
}

function applyReplacement(text: string, rep: TextReplacement): string {
  if (!rep.from) return text;
  const flags = rep.caseSensitive ? 'g' : 'gi';
  return text.replace(new RegExp(escapeRegex(rep.from), flags), rep.to);
}

export function applyVocabularyAndReplacements(
  text: string,
  options: {
    vocabulary?: readonly VocabularyEntry[];
    replacements?: readonly TextReplacement[];
    removeFillerWords?: boolean;
    language?: string | null;
  },
): string {
  let out = options.removeFillerWords ? stripSafeFillers(text, options.language) : text;
  for (const entry of options.vocabulary ?? []) out = applyVocabularyEntry(out, entry);
  for (const rep of options.replacements ?? []) out = applyReplacement(out, rep);
  return out.trim();
}
