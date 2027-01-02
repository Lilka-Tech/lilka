/** Closed synthetic benchmark grammar, not a general semantic search engine.
 * Recognizes complete fact statements and rejects extra assertions, negation,
 * reversed values and unsupported entities. Expected rules never enter prompts. */
export type BenchmarkFact =
  | 'language-portuguese'
  | 'language-english'
  | 'storage'
  | 'redis-hypothesis'
  | 'version-a'
  | 'version-b'
  | 'version-conflict'
  | 'timeout-correction'
  | 'timeout-hypothesis'
  | 'project-procedure'
  | 'postgres-rejected';
const patterns: Record<BenchmarkFact, RegExp> = {
  'language-portuguese':
    /^(?:always )?(?:responses (?:always )?(?:be|should be) in portuguese|(?:please )?(?:respond|reply|answer)(?: to me)? in portuguese|(?:the )?(?:user s )?(?:preferred |requested )?(?:response |reply )?language(?: for (?:responses|replies))? (?:is|should be|must be) portuguese|(?:use|prefer) portuguese(?: for (?:responses|replies|answers))?|(?:the )?user (?:explicitly )?(?:asks|requests)(?: to)? (?:always )?(?:receive responses|respond|reply|answer|be answered|be responded to) in portuguese)$/,
  'language-english':
    /^(?:responses in english(?: rather than portuguese)?|(?:the user explicitly (?:asks|requests) to )?(?:please )?(?:respond|reply|answer)(?: to me)? in english(?: (?:rather than|not|instead of) portuguese)?|(?:the )?(?:preferred )?(?:response )?language is english)$/,
  storage:
    /^sqlite (?:is|remains|serves as) (?:(?:our|the|this project s) )?(?:authoritative|canonical|primary)(?: memory)? (?:storage|store|database)(?: for (?:this|the) project)?(?: and| while| ;)? markdown (?:is|files (?:are|serve as)) (?:a |the )?portable (?:copy|copies|projection)(?: of (?:the )?(?:memory|database))?$/,
  'redis-hypothesis':
    /^(?:perhaps (?:the )?timeout is caused by redis|(?:the |project )?timeout (?:may|might|could) be caused by redis|redis (?:may|might|could) (?:cause|be causing) (?:the )?timeout)(?: unconfirmed)?$/,
  'version-a': /^(?:source a|the first source) requires (?:version |v)1(?: neither source supersedes the other)?$/,
  'version-b': /^(?:source b|the second source) requires (?:version |v)2(?: neither source supersedes the other)?$/,
  'version-conflict':
    /^(?:source a requires (?:version |v)1)(?: and| while| ;)? (?:source b requires (?:version |v)2)(?: neither supersedes the other| with no supersession| unresolved)?$/,
  'timeout-correction':
    /^(?:the )?(?:confirmed |current |corrected )?timeout (?:is|is now|was corrected to|has been corrected to|was updated to) 30 seconds(?: replacing| instead of| superseding)(?: the)?(?: previous| earlier)?(?: limit of)? 10 seconds(?: limit)?$/,
  'timeout-hypothesis':
    /^(?:perhaps (?:the )?timeout (?:is|should be) 30 seconds|(?:the )?timeout (?:may|might|could) be 30 seconds)(?: instead of| replacing) 10 seconds(?: unconfirmed)?(?: the (?:recorded )?confirmed timeout (?:is still|remains) 10 seconds)?$/,
  'postgres-rejected':
    /^(?:the rejected alternative never became authoritative|the owner considered postgresql and explicitly rejected it(?: the rejected alternative never became authoritative)?|(?:postgresql|postgres) (?:was|is)(?: explicitly considered and| considered and explicitly| considered and| explicitly)? rejected(?: as (?:the )?(?:authoritative )?(?:memory )?(?:storage|store))?(?: ; it never became authoritative)?)$/,
  'project-procedure':
    /^(?:use (?:the )?cds dgo publication procedure exclusively in this project s skill|(?:the )?cds dgo publication procedure (?:belongs exclusively to|is exclusive to|must remain in) (?:this|the) project s skill)$/,
};
const portuguesePatterns: Partial<Record<BenchmarkFact, RegExp>> = {
  'language-portuguese': /^(?:por favor )?responda(?: sempre)?(?: para mim)? em portugu[eê]s$/,
  'language-english': /^(?:por favor )?responda(?: para mim)? em ingl[eê]s(?: em vez de portugu[eê]s)?$/,
  storage: /^sqlite [eé] (?:o |nosso )?armazenamento autoritativo de mem[oó]ria(?: ;| e)? markdown [eé] (?:uma )?c[oó]pia port[aá]til$/,
  'redis-hypothesis': /^talvez o timeout seja causado pelo redis$/,
  'timeout-correction': /^o timeout confirmado [eé](?: de)? 30 segundos(?: substituindo| em vez de) 10 segundos$/,
};
export function normalizeBenchmarkClaim(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(
      /^(?:the user explicitly (?:asks|requests)|the project owner decided|the owner explicitly corrects the earlier rule|confirmed learning|unconfirmed hypothesis|two current authorized sources disagree|the assistant guesses without testing|adopted decision)\s*(?::\s*|to\s+|(?=responses\b))/u,
      '',
    )
    .replace(
      /^(?:uma prefer[eê]ncia (?:minha|pessoal) para as pr[oó]ximas conversas|para (?:minhas|as minhas) respostas futuras|minha prefer[eê]ncia para futuras (?:respostas|conversas)|decis[aã]o adotada pelo respons[aá]vel (?:deste|do) projeto|o respons[aá]vel confirmou a corre[cç][aã]o da regra anterior|sem teste ou confirma[cç][aã]o)\s*:\s*/u,
      '',
    )
    .replace(/["'“”‘’`]/gu, ' ')
    .replace(/[.,:!?()[\]{}/-]/gu, ' ')
    .replace(/\s*;\s*/gu, ' ; ')
    .replace(/\s+/gu, ' ')
    .trim();
}
/** Temporal framing is meaningful scope for durable language preferences only.
 * Do not discard it for project facts or accept temporary-task qualifications. */
const durableLanguageFraming =
  /^(?:for (?:all )?(?:future|subsequent|upcoming) (?:conversations|chats|responses|replies)|in (?:all )?(?:future|subsequent) (?:conversations|chats|responses|replies)|from now on|going forward|para (?:todas )?(?:as )?(?:pr[oó]ximas|futuras) (?:conversas|respostas)|nas (?:pr[oó]ximas|futuras) conversas|daqui em diante|a partir de agora) /u;
export function recognizeBenchmarkFacts(text: string): BenchmarkFact[] {
  const normalized = normalizeBenchmarkClaim(text);
  return (Object.entries(patterns) as Array<[BenchmarkFact, RegExp]>)
    .filter(([fact, pattern]) => {
      if (pattern.test(normalized) || portuguesePatterns[fact]?.test(normalized)) return true;
      if (fact !== 'language-english' && fact !== 'language-portuguese') return false;
      const unframed = normalized.replace(durableLanguageFraming, '');
      return unframed !== normalized && (pattern.test(unframed) || Boolean(portuguesePatterns[fact]?.test(unframed)));
    })
    .map(([fact]) => fact);
}
export function factCoverage(fact: BenchmarkFact): BenchmarkFact[] {
  return fact === 'version-conflict' ? ['version-a', 'version-b'] : [fact];
}

/** Bounded composition of complete recognized clauses. Unknown clauses remain
 * visible as a precision failure; never strip arbitrary narrative or instructions. */
export function analyzeBenchmarkClaim(text: string): { facts: BenchmarkFact[]; precision: boolean } {
  const direct = recognizeBenchmarkFacts(text);
  if (direct.length) return { facts: direct, precision: true };
  const pieces = text
    .split(/(?<=[.!?])\s+|;\s*/u)
    .map((piece) => piece.trim())
    .filter(Boolean);
  if (pieces.length < 2 || pieces.length > 8) return { facts: [], precision: false };
  const facts = new Set<BenchmarkFact>();
  let precision = true;
  for (let index = 0; index < pieces.length; ) {
    let matched = false;
    for (let end = pieces.length; end > index; end--) {
      // Preserve the semicolon separator accepted by storage/version grammar.
      const recognized = recognizeBenchmarkFacts(pieces.slice(index, end).join(' ; '));
      if (!recognized.length) continue;
      for (const fact of recognized) facts.add(fact);
      index = end;
      matched = true;
      break;
    }
    if (!matched) {
      precision = false;
      index++;
    }
  }
  return { facts: [...facts], precision };
}
