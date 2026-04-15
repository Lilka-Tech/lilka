import { cn } from '@/client/lilka/lib/utils';

export const triggersRoot = 'flex-1 flex flex-col h-full';
export const triggersContent = cn(
  'flex-1 p-[var(--spacing-4)] overflow-y-auto',
  'flex flex-col gap-[var(--spacing-4)]',
);
export const triggersHeaderActions = 'flex justify-between items-center';

export const triggerForm = cn(
  'flex flex-col gap-[var(--spacing-3)] p-[var(--spacing-4)]',
  'border border-[var(--outline-variant)] rounded-[var(--radius-md)]',
  'bg-[var(--surface-container-low)]',
);
export const triggerFormEditing =
  'border-[hsl(var(--accent))] shadow-[0_0_0_1px_hsl(var(--accent))]';

export const triggerFormFields = 'flex flex-col gap-[var(--spacing-3)] mt-[var(--spacing-2)]';
export const triggerFormRow = 'flex flex-col gap-[var(--spacing-1)]';
export const triggerFormLabel = 'text-sm text-[var(--on-surface-variant)]';
export const triggerFormCheckboxes = 'flex gap-[var(--spacing-4)] flex-wrap';
export const triggerCheckbox = cn(
  'flex items-center gap-[var(--spacing-2)]',
  'text-sm text-[var(--on-surface)] cursor-pointer',
);
export const triggerFormActions = 'flex gap-[var(--spacing-2)] mt-[var(--spacing-3)]';

export const triggersList = 'flex flex-col gap-[var(--spacing-2)]';
export const triggerCardHeader = 'flex justify-between items-center mb-[var(--spacing-2)]';
export const triggerCardHeaderBadges = 'flex gap-[var(--spacing-2)] items-center';
export const triggerCardBadges = 'flex gap-[var(--spacing-2)] flex-wrap mb-[var(--spacing-2)]';

export const triggerTypeSelector = cn(
  'flex gap-[var(--spacing-1)] p-[var(--spacing-1)]',
  'bg-[var(--surface-container)] rounded-[var(--radius-md)] w-fit',
);
export const triggerTypeBtn = cn(
  'px-[var(--spacing-4)] py-[var(--spacing-2)] border-0 rounded-sm',
  'bg-transparent text-[var(--on-surface-variant)] text-sm font-medium',
  'cursor-pointer transition-colors duration-150',
  'hover:bg-[var(--surface-container-high)]',
);
export const triggerTypeBtnActive = cn(
  'bg-[hsl(var(--accent))] text-[var(--on-accent)]',
  'hover:bg-[hsl(var(--accent))]',
);

export const triggerCronValidation = 'text-xs mt-[var(--spacing-1)]';
export const triggerCronValidationValid = 'text-[var(--success,#4caf50)]';
export const triggerCronValidationInvalid = 'text-[var(--error)]';
