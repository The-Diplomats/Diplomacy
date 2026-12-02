export function LoadFailedScreen({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black text-white">
      <div className="text-center">
        <div className="text-lg font-semibold">{title}</div>
        <div className="text-sm text-white/60">Check your connection and try again.</div>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-md bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90"
      >
        Retry
      </button>
    </div>
  );
}
