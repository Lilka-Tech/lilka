export function GenericFeatureSkeleton() {
  return (
    <div className="flex h-full w-full animate-pulse flex-col items-center justify-center bg-[var(--surface-basis)] p-8">
      <div className="flex w-full max-w-4xl flex-col gap-6">
        <div className="h-10 w-1/3 rounded-lg bg-[var(--surface-container-high)]" />
        <div className="h-[400px] w-full rounded-xl bg-[var(--surface-container-highest)]" />
        <div className="space-y-3">
          <div className="h-4 w-full rounded bg-[var(--surface-container-high)]" />
          <div className="h-4 w-5/6 rounded bg-[var(--surface-container-high)]" />
          <div className="h-4 w-2/3 rounded bg-[var(--surface-container-high)]" />
        </div>
      </div>
    </div>
  );
}
