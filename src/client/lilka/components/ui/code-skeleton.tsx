export function CodeSkeleton() {
  return (
    <div className="flex h-full w-full bg-[var(--surface-basis)]">
      <div className="w-[300px] border-r border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-4">
        <div className="mb-4 h-6 w-3/4 animate-pulse rounded bg-[var(--surface-container-highest)]" />
        <div className="space-y-2">
          <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-container-high)]" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--surface-container-high)]" />
          <div className="h-4 w-4/6 animate-pulse rounded bg-[var(--surface-container-high)]" />
        </div>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="mb-4 flex gap-2 border-b border-[var(--outline-variant)] pb-2">
          <div className="h-6 w-24 animate-pulse rounded bg-[var(--surface-container-high)]" />
          <div className="h-6 w-24 animate-pulse rounded bg-[var(--surface-container-highest)]" />
        </div>
        <div className="flex-1 animate-pulse rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]" />
      </div>
    </div>
  );
}
