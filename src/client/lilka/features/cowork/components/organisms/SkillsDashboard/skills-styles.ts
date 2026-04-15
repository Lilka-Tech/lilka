import { cn } from '@/client/lilka/lib/utils';

export const skillsRoot = 'flex-1 flex flex-col h-full';
export const skillsBody = cn(
  'flex-1 overflow-y-auto p-[var(--spacing-6)]',
  'flex flex-col gap-[var(--spacing-6)]',
);

export const skillsChipsGrid = cn(
  'grid gap-[var(--spacing-2)]',
  '[grid-template-columns:repeat(auto-fill,minmax(140px,1fr))]',
);

export const skillCardChip = cn(
  'px-[var(--spacing-3)] py-[var(--spacing-2)] text-sm font-medium font-sans',
  'rounded-[var(--radius-md)] border border-[var(--outline-variant)]',
  'bg-transparent text-[var(--on-surface)] cursor-pointer text-center',
  'transition-all duration-150',
  'hover:bg-[var(--accent-container)] hover:border-[hsl(var(--accent))] hover:text-[hsl(var(--accent))]',
);

export const skillCardHeader = 'flex justify-between items-center';

export const skillsSearch = 'flex flex-col gap-[var(--spacing-4)]';
export const skillsSearchBar = cn(
  'flex items-end gap-[var(--spacing-4)]',
  '[&>.lilka-form-field]:flex-1',
);

export const skillsCreateHint = 'mb-[var(--spacing-2)]';
export const skillsCreateHintCode = cn(
  '[&_code]:font-mono [&_code]:bg-[var(--surface-container-high)]',
  '[&_code]:px-1 [&_code]:py-px [&_code]:rounded-sm [&_code]:text-[0.85em]',
);

export const skillsForm = 'flex flex-col gap-[var(--spacing-4)] mb-[var(--spacing-4)]';

export const skillTemplateTextarea = cn(
  'w-full bg-[var(--surface-container-low)] border border-[var(--outline-variant)]',
  'rounded-[var(--radius-md)] text-[var(--on-surface)] p-[var(--spacing-3)]',
  'font-mono text-[13px] resize-y outline-none box-border',
  'transition-colors duration-150',
  'focus:border-[hsl(var(--accent))]',
);

export const skillsCreateActions = 'flex justify-end gap-[var(--spacing-3)]';

export const skillEditBody = 'gap-[var(--spacing-4)]';
export const skillEditFields = cn('flex gap-[var(--spacing-3)] [&>*]:flex-1');
export const skillEditTemplate = 'flex flex-col gap-[var(--spacing-2)] flex-1 min-h-0';

export const skillTemplateEditor = cn(
  'flex-1 w-full min-h-[200px] resize-none',
  'bg-[var(--surface-container-low)] border border-[var(--outline-variant)]',
  'rounded-[var(--radius-md)] text-[var(--on-surface)] p-[var(--spacing-4)]',
  'font-mono text-[13px] leading-[1.6] outline-none box-border',
  'transition-colors duration-150',
  'focus:border-[hsl(var(--accent))]',
  'placeholder:text-[var(--on-surface-variant)] placeholder:opacity-60',
);

export const skillDangerZone = cn(
  'border rounded-[var(--radius-md)] overflow-hidden shrink-0',
  'border-[color-mix(in_srgb,var(--error)_30%,transparent)]',
);
export const skillDangerZoneTitle = cn(
  'block px-[var(--spacing-3)] py-[var(--spacing-2)]',
  'bg-[color-mix(in_srgb,var(--error)_10%,transparent)]',
  'text-[var(--error)] font-semibold text-xs tracking-[0.02em]',
);
export const skillDangerZoneContent = cn(
  'p-[var(--spacing-3)] flex items-center justify-between',
  'gap-[var(--spacing-3)]',
);
export const skillDangerZoneInfo = 'flex flex-col gap-0.5 min-w-0';

export const skillGroupCreateRow = cn(
  'flex gap-[var(--space-sm)] items-end mb-[var(--space-md)]',
  '[&_.form-field]:flex-1',
);

export const skillsCreateCta = cn(
  'flex items-center gap-[var(--spacing-3)] p-[var(--spacing-4)]',
  'border border-[hsl(var(--accent))] rounded-[var(--radius-md)]',
  'bg-[color-mix(in_srgb,hsl(var(--accent))_8%,transparent)]',
  'cursor-pointer transition-[background,border-color] duration-150',
  'hover:bg-[color-mix(in_srgb,hsl(var(--accent))_15%,transparent)]',
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[hsl(var(--accent))] focus-visible:outline-offset-2',
);
export const skillsCreateCtaIcon = cn(
  'flex items-center justify-center w-10 h-10 rounded-[var(--radius-md)] shrink-0',
  'bg-[color-mix(in_srgb,hsl(var(--accent))_15%,transparent)]',
  'text-[hsl(var(--accent))]',
);
export const skillsCreateCtaContent = 'flex-1 min-w-0';
export const skillsCreateCtaTitle = 'font-semibold mb-0.5';
export const skillsCreateCtaArrow = 'text-[var(--on-surface-variant)] shrink-0';

export const skillsCreateDivider = cn(
  'flex items-center gap-[var(--spacing-3)] my-[var(--spacing-4)]',
  "before:content-[''] before:flex-1 before:h-px before:bg-[var(--outline-variant)]",
  "after:content-[''] after:flex-1 after:h-px after:bg-[var(--outline-variant)]",
  '[&>span]:text-xs [&>span]:text-[var(--on-surface-variant)] [&>span]:whitespace-nowrap',
);
