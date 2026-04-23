import { REASONING_TAG_REGEX } from '../dtos/messages.dto';

export class ReasoningTagsHelper {
  static strip(text: string): string {
    return text.replace(REASONING_TAG_REGEX, '');
  }
}
