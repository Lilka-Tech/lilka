import type { IconName } from '@/client/lilka/components/atoms/Icon';

export interface PaletteCommand {
  /** Stable unique id; re-registering the same id replaces the command. */
  id: string;
  label: string;
  group: string;
  icon?: IconName;
  keywords?: string[];
  /** Display hint such as "⌘K". */
  shortcut?: string;
  run: () => void | Promise<void>;
}

export interface CommandPaletteApi {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  toggle: () => void;
  /** Registers commands and returns the unregister function. */
  register: (commands: PaletteCommand[]) => () => void;
}
