import type { KnowledgeCitationReference, KnowledgeCitationValidation } from './knowledge-retrieval.service';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
function key(reference: KnowledgeCitationReference): string {
  return canonical([reference.chunkId, reference.sourceId, reference.sourceVersionId, reference.location]);
}
export function validateKnowledgeReferences(citations: KnowledgeCitationReference[], references: KnowledgeCitationReference[]): KnowledgeCitationValidation {
  const allowed = new Set(citations.map(key));
  return {
    valid: references.filter((ref) => allowed.has(key(ref))),
    invalid: references.filter((ref) => !allowed.has(key(ref))),
  };
}
export function validateKnowledgeResponse(citations: KnowledgeCitationReference[], text: string) {
  const references: KnowledgeCitationReference[] = [];
  const malformed: string[] = [];
  // Markers are single-line metadata. Only the structured references supplied by
  // retrieval authorize a citation; source text cannot grant itself authority.
  for (const match of text.matchAll(/\[knowledge\b[^\n]*?(?=\[knowledge\b|$)/gm)) {
    const segment = match[0];
    const prefix = /^\[knowledge\s+chunkId=(\S+)\s+sourceId=(\S+)\s+sourceVersionId=(\S+)\s+location=/.exec(segment);
    let parsed: KnowledgeCitationReference | undefined;
    if (prefix) {
      for (let end = segment.indexOf(']', prefix[0].length); end >= 0; end = segment.indexOf(']', end + 1)) {
        try {
          const location = JSON.parse(segment.slice(prefix[0].length, end).replace(/\s+score=[-\d.eE+]+$/, ''));
          if (location !== null && (typeof location !== 'object' || Array.isArray(location))) break;
          parsed = {
            chunkId: prefix[1] as never,
            sourceId: prefix[2] as never,
            sourceVersionId: prefix[3] as never,
            location,
          };
          break;
        } catch {
          /* A bracket inside JSON is not the end of the marker. */
        }
      }
    }
    if (parsed) references.push(parsed);
    else malformed.push(segment.slice(0, 500));
  }
  const checked = validateKnowledgeReferences(citations, references);
  const invalid: Array<KnowledgeCitationReference | string> = [...checked.invalid, ...malformed];
  return {
    ...checked,
    invalid,
    warning: invalid.length
      ? `\n\n⚠️ Knowledge: ${invalid.length} citação(ões) inválida(s). Essas referências não correspondem aos trechos recuperados para esta resposta.`
      : '',
  };
}
