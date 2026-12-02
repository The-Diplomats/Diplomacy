import type { Game } from '@diplomacy/contracts';
import { Link2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '../../../components/ui/button';

export function InviteBox({ game }: { game: Game }) {
  const link = game.inviteCode
    ? `${window.location.origin}/join/${game.inviteCode}`
    : `${window.location.origin}/game/${game.id}/join`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      toast.success('Invite link copied');
    } catch {
      toast.error("Couldn't copy the link", { description: link });
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
      {game.inviteCode ? (
        <div className="flex flex-col">
          <span className="text-xs text-muted-foreground">Invite code</span>
          <span className="font-mono text-sm font-semibold tracking-widest text-foreground">
            {game.inviteCode}
          </span>
        </div>
      ) : (
        <span className="text-sm text-muted-foreground">Anyone can join from the lobby.</span>
      )}
      <Button size="sm" variant="outline" onClick={() => void copyLink()}>
        <Link2 />
        Copy invite link
      </Button>
    </div>
  );
}
