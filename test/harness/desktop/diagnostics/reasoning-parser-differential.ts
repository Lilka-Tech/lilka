import { createInlineReasoningParser, stripInlineReasoningTags } from '@/client/lilka/utils/reasoningText';

let seed = 0x51eed;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed;
};
const atoms = [
  'a',
  ' ',
  '\n',
  '<',
  '>',
  '<think>',
  '</think>',
  '<think x="a">',
  '<think!>',
  '<thinking>',
  '<THINK>',
  '</THINK>',
  '<think_>',
  '<think->',
  '<think',
  '</thin',
  '🙂',
  'π',
  '\t',
  '<div>',
];
let cases = 0;
for (let trial = 0; trial < 1000; trial++) {
  const input = Array.from({ length: 1 + (random() % 16) }, () => atoms[random() % atoms.length]).join('');
  const parser = createInlineReasoningParser();
  let prefix = '';
  let reconstructed = '';
  for (let i = 0; i < input.length; ) {
    const count = 1 + (random() % 5);
    const chunk = input.slice(i, i + count);
    i += count;
    prefix += chunk;
    const out = parser.append(chunk);
    reconstructed = reconstructed.slice(0, reconstructed.length - out.retract) + out.append;
    const oracle = stripInlineReasoningTags(prefix);
    cases++;
    if (out.text !== oracle || reconstructed !== oracle) throw new Error(JSON.stringify({ trial, prefix, actual: out.text, reconstructed, oracle }));
  }
}
console.log(JSON.stringify({ trials: 1000, prefixes: cases, status: 'passed' }));
