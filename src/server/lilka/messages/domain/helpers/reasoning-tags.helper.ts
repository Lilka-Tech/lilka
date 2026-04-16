import { REASONING_TAG_REGEX } from '../types/reasoning-tags.const';

export class ReasoningTagsHelper {
  static strip(text: string): string {
    return text.replace(REASONING_TAG_REGEX, '');
  }
}
