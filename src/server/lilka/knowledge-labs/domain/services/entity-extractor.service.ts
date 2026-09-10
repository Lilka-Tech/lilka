import { Injectable } from '@nestjs/common';

/**
 * Deterministic, dependency-free named-entity extraction used to populate `KnowledgeChunkEntity.entities`.
 * This is intentionally lightweight (no model): it captures the salient noun-like tokens that make
 * co-occurrence edges useful for graph visualization and retrieval expansion. It is a heuristic, not
 * a linguistic parser — precision is traded for zero cost and full determinism.
 *
 * Signals captured:
 *  - Proper-noun phrases: runs of Capitalized/UPPERCASE words (e.g. "Payment Container", "GTM").
 *  - Quoted terms: text inside single or double quotes or backticks.
 *  - Identifier-like tokens: camelCase/PascalCase/snake_case identifiers common in code and configs.
 *
 * Extracted entities are normalized (trimmed, collapsed whitespace) and de-duplicated per call, and
 * capped to keep chunk metadata bounded.
 */
@Injectable()
export class EntityExtractorService {
  private static readonly MAX_ENTITIES_PER_CHUNK = 24;
  private static readonly MIN_LENGTH = 2;
  private static readonly MAX_LENGTH = 64;

  // Common lowercase stop-words that should never stand alone as entities.
  private static readonly STOP = new Set([
    'the',
    'a',
    'an',
    'and',
    'for',
    'with',
    'that',
    'this',
    'from',
    'into',
    'your',
    'you',
    'are',
    'was',
    'were',
    'não',
    'com',
    'para',
    'que',
    'uma',
    'um',
    'dos',
    'das',
    'o',
    'os',
    'as',
    'e',
  ]);

  extract(text: string): string[] {
    if (!text?.trim()) return [];
    const found = new Map<string, string>(); // normalizedKey -> display form

    const add = (raw: string) => {
      let value = raw.trim().replace(/\s+/g, ' ');
      // Drop a leading stop-word that a sentence-initial capital pulled into a phrase (e.g. "The Payment Container").
      const words = value.split(' ');
      while (words.length > 1 && EntityExtractorService.STOP.has(words[0].toLowerCase())) words.shift();
      value = words.join(' ');
      if (value.length < EntityExtractorService.MIN_LENGTH || value.length > EntityExtractorService.MAX_LENGTH) return;
      const key = value.toLowerCase();
      if (EntityExtractorService.STOP.has(key)) return;
      if (!found.has(key)) found.set(key, value);
    };

    // Proper-noun phrases: one or more Capitalized/ALLCAPS words (allowing digits, & and -).
    for (const match of text.matchAll(/\b([\p{Lu}][\p{L}\p{N}&-]*(?:\s+[\p{Lu}][\p{L}\p{N}&-]*)*)\b/gu)) {
      add(match[1]);
    }
    // Quoted terms (single, double, backtick).
    for (const match of text.matchAll(/["'`]([^"'`\n]{2,64})["'`]/g)) {
      add(match[1]);
    }
    // Identifier-like tokens: camelCase, PascalCase, snake_case, kebab identifiers with a digit/underscore/hyphen.
    for (const match of text.matchAll(/\b([\p{L}][\p{L}\p{N}]*(?:[_-][\p{L}\p{N}]+)+|[a-z]+[A-Z][\p{L}\p{N}]*)\b/gu)) {
      add(match[1]);
    }

    return [...found.values()].slice(0, EntityExtractorService.MAX_ENTITIES_PER_CHUNK);
  }
}
