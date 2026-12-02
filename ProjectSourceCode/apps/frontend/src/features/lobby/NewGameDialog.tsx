import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { problemMessage } from '../../api/errors';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { useCreateGame } from './hooks';

const NAME_MAX_LENGTH = 120;

export function NewGameDialog() {
  const navigate = useNavigate();
  const create = useCreateGame();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);

  // Stays open while creating: closing would drop the navigation into the game being made.
  function handleOpenChange(next: boolean) {
    if (!next && create.isPending) {
      return;
    }
    setOpen(next);
    if (!next) {
      create.reset();
    }
  }

  function handleSubmit(event: { preventDefault(): void }) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '' || create.isPending) {
      return;
    }
    create.mutate(
      { name: trimmed, private: isPrivate },
      { onSuccess: (game) => navigate(`/game/${game.id}`) },
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button />}>
        <Plus />
        New game
      </DialogTrigger>
      <DialogContent>
        <form className="flex flex-col gap-6" onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>New game</DialogTitle>
            <DialogDescription>
              You take the first seat. Start once at least 3 players have joined; AI fills the rest.
            </DialogDescription>
          </DialogHeader>

          {create.error && (
            <Alert variant="destructive">
              <AlertDescription className="text-destructive">
                {problemMessage(create.error)}
              </AlertDescription>
            </Alert>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-game-name">Name</Label>
            <Input
              id="new-game-name"
              value={name}
              maxLength={NAME_MAX_LENGTH}
              required
              autoFocus
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <label className="flex items-start gap-2.5 text-sm">
            <Checkbox
              checked={isPrivate}
              onCheckedChange={(checked) => setIsPrivate(checked)}
              className="mt-0.5"
            />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium text-foreground">Private</span>
              <span className="text-muted-foreground">
                Only people with the invite code can join.
              </span>
            </span>
          </label>

          <DialogFooter>
            <Button type="submit" disabled={create.isPending || name.trim() === ''}>
              {create.isPending ? 'Creating…' : 'Create game'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
