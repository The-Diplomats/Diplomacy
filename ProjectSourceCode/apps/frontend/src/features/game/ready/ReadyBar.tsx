import type { ReadinessStatus } from '@diplomacy/contracts';
import { CheckCircle2, Circle } from 'lucide-react';

import { useNow } from '../../../lib/use-now';

type Props = {
  status?: ReadinessStatus;
  /** Orders still saving; readying now could finish before them and be undone. */
  saving: boolean;
  votedSkip: boolean;
  pending: boolean;
  onToggle: (ready: boolean) => void;
  onSkip: () => void;
};

const BAR =
  'pointer-events-auto flex h-9 items-center gap-2 rounded-full shadow-lg backdrop-blur-sm';

/**
 * The player's main action: mark their orders final. Once everyone who must act is ready it becomes
 * the grace countdown, which all of them can vote to skip.
 */
export function ReadyBar({ status, saving, votedSkip, pending, onToggle, onSkip }: Props) {
  if (!status) {
    return null;
  }
  const count = `${status.readyCount}/${status.affectedCount}`;
  if (!status.affected) {
    return (
      <div className={`${BAR} bg-card/95 px-4 text-xs text-muted-foreground ring-1 ring-border`}>
        <span>Nothing to order this phase</span>
        <span className="tabular-nums">{count} ready</span>
      </div>
    );
  }
  const busy = saving || pending;
  const toggle = (
    // aria-disabled rather than disabled, so the button keeps keyboard focus while it saves.
    <button
      type="button"
      aria-pressed={status.ready}
      aria-disabled={busy}
      title="Your orders are final; the phase resolves early once everyone is ready"
      onClick={() => {
        if (!busy) {
          onToggle(!status.ready);
        }
      }}
      className={`flex h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold transition aria-disabled:opacity-70 ${
        status.ready
          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
          : 'bg-card/95 text-card-foreground ring-1 ring-border hover:bg-card'
      }`}
    >
      {status.ready ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
      <span>Ready</span>
      <span
        className={`text-xs font-normal tabular-nums ${status.ready ? 'text-white/80' : 'text-muted-foreground'}`}
      >
        {count}
      </span>
    </button>
  );
  if (!status.graceActive || !status.graceEndsAt) {
    return <div className={BAR}>{toggle}</div>;
  }
  return (
    <div className={`${BAR} bg-emerald-600 pr-1 text-white`}>
      {toggle}
      <GraceCountdown
        status={status}
        endsAt={status.graceEndsAt}
        votedSkip={votedSkip}
        pending={pending}
        onSkip={onSkip}
      />
    </div>
  );
}

function GraceCountdown({
  status,
  endsAt,
  votedSkip,
  pending,
  onSkip,
}: Pick<Props, 'votedSkip' | 'pending' | 'onSkip'> & { status: ReadinessStatus; endsAt: string }) {
  const now = useNow(1000);
  const seconds = Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 1000));
  // Nothing left to skip once the time is up; the board moves on when the resolved phase arrives.
  if (seconds === 0) {
    return <span className="pr-3 text-xs font-medium">Resolving…</span>;
  }
  const canSkip = !votedSkip && !pending;
  return (
    <>
      <span className="text-xs">
        All ready · resolving in{' '}
        <span className="font-mono font-bold tabular-nums">{clock(seconds)}</span>
      </span>
      <button
        type="button"
        aria-disabled={!canSkip}
        onClick={() => {
          if (canSkip) {
            onSkip();
          }
        }}
        className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold transition hover:bg-white/25 aria-disabled:opacity-70"
      >
        {votedSkip ? 'Voted to skip' : 'Skip wait'}{' '}
        <span className="font-normal tabular-nums">
          {status.skipGraceVotes}/{status.affectedCount}
        </span>
      </button>
    </>
  );
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
