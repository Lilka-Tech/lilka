import { type ComponentProps, createContext, type ReactNode, useContext, useState } from 'react';

interface DisclosureContextValue {
  open: boolean;
  setOpen: (next: boolean) => void;
}

const DisclosureContext = createContext<DisclosureContextValue>({
  open: false,
  setOpen: () => undefined,
});

export interface DisclosureRootProps extends Omit<ComponentProps<'div'>, 'children'> {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

export function DisclosureRoot({ open: controlledOpen, defaultOpen = false, onOpenChange, children, ...props }: DisclosureRootProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  return (
    <DisclosureContext.Provider value={{ open, setOpen }}>
      <div data-state={open ? 'open' : 'closed'} {...props}>
        {children}
      </div>
    </DisclosureContext.Provider>
  );
}

export function DisclosureTrigger({ onClick, ...props }: ComponentProps<'button'>) {
  const { open, setOpen } = useContext(DisclosureContext);
  return (
    <button
      type="button"
      aria-expanded={open}
      data-state={open ? 'open' : 'closed'}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) setOpen(!open);
      }}
      {...props}
    />
  );
}

export function DisclosureContent({ children, ...props }: ComponentProps<'div'>) {
  const { open } = useContext(DisclosureContext);
  if (!open) return null;
  return (
    <div data-state="open" {...props}>
      {children}
    </div>
  );
}
