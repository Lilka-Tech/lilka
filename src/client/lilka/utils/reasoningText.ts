export function stripInlineReasoningTags(text: string): string {
  // Remove complete <think>...</think> blocks (and trailing newline)
  let result = text.replace(/<think\b[^>]*>[\s\S]*?<\/think>\s*/gi, '');
  // Remove stray closing </think> and everything before it (malformed)
  result = result.replace(/^[\s\S]*?<\/think>\s*/i, '');
  // Remove trailing unclosed <think> tag (streaming partial)
  result = result.replace(/<think\b[^>]*>[\s\S]*$/i, '');
  return result;
}

/** Incremental equivalent of stripInlineReasoningTags; only unfinished tag prefixes are revisited. */
export function createInlineReasoningParser() {
  let visible = '';
  let raw = '';
  let fallback = false;
  let strayClosingSeen = false;
  let pending = '';
  let mode: 'outside' | 'inside' | 'opening' = 'outside';
  let openingStart = 0;
  let skipWhitespace = false;
  let scannedCharacters = 0;
  const currentText = () => visible + (mode === 'outside' ? pending : '');
  return {
    get scannedCharacters() {
      return scannedCharacters;
    },
    append(delta: string) {
      const previousText = currentText();
      const previousLength = previousText.length;
      raw += delta;
      if (!fallback && !pending && mode !== 'opening' && delta.indexOf('<') === -1 && !skipWhitespace) {
        if (mode === 'outside') visible += delta;
        scannedCharacters += delta.length;
        return { text: visible, retract: 0, append: mode === 'outside' ? delta : '' };
      }
      let changedFrom = previousLength - (mode === 'outside' ? pending.length : 0);
      for (let offset = 0; offset < delta.length; ) {
        const char = delta[offset];
        if (mode === 'opening') {
          if (char === '<') fallback = true;
          scannedCharacters++;
          offset++;
          if (char === '>') {
            visible = visible.slice(0, openingStart);
            changedFrom = Math.min(changedFrom, openingStart);
            mode = 'inside';
          } else visible += char;
          continue;
        }
        if (pending) {
          scannedCharacters++;
          offset++;
          pending += char;
          const lower = pending.toLowerCase();
          if (lower === '</think>') {
            if (mode === 'outside' && strayClosingSeen) {
              visible += pending;
              pending = '';
              skipWhitespace = false;
              continue;
            }
            if (mode === 'outside') {
              visible = '';
              changedFrom = 0;
              strayClosingSeen = true;
            }
            mode = 'outside';
            pending = '';
            skipWhitespace = true;
          } else if (lower.startsWith('<think') && lower.length > 6 && !/\w/.test(lower[6])) {
            if (mode === 'inside') {
              pending = '';
            } else if (char === '>') {
              if (/<(?:\/?(?:t(?:h(?:i(?:n(?:k)?)?)?)?)?)?$/i.test(visible.slice(-8))) fallback = true;
              mode = 'inside';
              pending = '';
            } else {
              if (/<(?:\/?(?:t(?:h(?:i(?:n(?:k)?)?)?)?)?)?$/i.test(visible.slice(-8))) fallback = true;
              openingStart = visible.length;
              visible += pending;
              mode = 'opening';
              pending = '';
            }
          } else if (!'<think'.startsWith(lower) && !'</think>'.startsWith(lower)) {
            const restart = char === '<';
            if (mode === 'outside') visible += restart ? pending.slice(0, -1) : pending;
            pending = restart ? '<' : '';
          }
          continue;
        }
        if (mode === 'outside' && skipWhitespace) {
          if (/\s/.test(char)) {
            scannedCharacters++;
            offset++;
            continue;
          }
          skipWhitespace = false;
        }
        if (char === '<') {
          pending = '<';
          scannedCharacters++;
          offset++;
          continue;
        }
        const next = delta.indexOf('<', offset);
        const end = next === -1 ? delta.length : next;
        if (mode === 'outside') visible += delta.slice(offset, end);
        scannedCharacters += end - offset;
        offset = end;
      }
      let text = currentText();
      if (fallback) {
        scannedCharacters += raw.length;
        text = stripInlineReasoningTags(raw);
        changedFrom = 0;
        while (changedFrom < previousText.length && changedFrom < text.length && previousText[changedFrom] === text[changedFrom]) changedFrom++;
        // Ambiguous malformed markup keeps the legacy regex semantics.
        visible = text;
        pending = '';
        mode = 'outside';
      }
      return { text, retract: previousLength - changedFrom, append: text.slice(changedFrom) };
    },
  };
}
