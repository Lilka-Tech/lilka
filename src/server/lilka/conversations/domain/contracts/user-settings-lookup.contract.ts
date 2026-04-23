import type { UserSettingsDefaults } from '../dtos/conversation.dto';

/**
 * Port for obtaining the default user settings used as fallbacks when the
 * agent does not define its own generation parameters.
 */
export abstract class UserSettingsLookupContract {
  abstract getOrCreateDefault(): Promise<UserSettingsDefaults>;
}
