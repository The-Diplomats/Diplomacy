import { Loader2 } from 'lucide-react';

// The spinner animates `transform`, which runs off the main thread, so it keeps turning while the
// page under it is busy painting the map.
export function LoadingScreen({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black"
    >
      <Loader2 className="spin-forever h-16 w-16 text-white" />
    </div>
  );
}
