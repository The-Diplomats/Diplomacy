import { useState } from 'react';

import { problemMessage } from '../../../api/errors';
import { Alert, AlertDescription } from '../../../components/ui/alert';
import { Button } from '../../../components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../components/ui/dialog';

type Props = {
  label: string;
  title: string;
  description: string;
  confirmLabel: string;
  dismissLabel: string;
  pending: boolean;
  error: Error | null;
  onConfirm: () => void;
  /** Clears a failed attempt, so reopening doesn't show its error. */
  onReset: () => void;
};

export function ConfirmButton({
  label,
  title,
  description,
  confirmLabel,
  dismissLabel,
  pending,
  error,
  onConfirm,
  onReset,
}: Props) {
  const [open, setOpen] = useState(false);

  function handleOpenChange(next: boolean) {
    if (pending) {
      return;
    }
    if (next) {
      onReset();
    }
    setOpen(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button variant="ghost" size="sm" />}>{label}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertDescription className="text-destructive">
              {problemMessage(error)}
            </AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />} disabled={pending}>
            {dismissLabel}
          </DialogClose>
          <Button variant="destructive" disabled={pending} onClick={onConfirm}>
            {pending ? 'Working…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
