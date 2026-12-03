import type { GameEnded } from '@diplomacy/contracts';
import { useNavigate } from 'react-router';

import { FLAG_URL } from '../../../assets/flags';
import { Button } from '../../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog';
import { POWER_NAMES } from '../names';

type Props = {
  ended: GameEnded | null;
  onClose: () => void;
};

export function GameEndedDialog({ ended, onClose }: Props) {
  const navigate = useNavigate();
  return (
    <Dialog open={ended !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {ended && (
          <>
            <DialogHeader className="items-center text-center">
              {ended.winnerPower && (
                <img
                  src={FLAG_URL[ended.winnerPower]}
                  alt=""
                  className="mb-2 h-16 w-16 rounded-full object-cover shadow-lg"
                />
              )}
              <DialogTitle>{headline(ended)}</DialogTitle>
              <DialogDescription>{explanation(ended)}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={() => navigate('/lobby')}>Back to the lobby</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function headline({ status, winnerPower }: GameEnded): string {
  if (status === 'abandoned') {
    return 'The game was abandoned';
  }
  return winnerPower ? `${POWER_NAMES[winnerPower]} wins` : 'The game ended in a draw';
}

function explanation({ status, winnerPower }: GameEnded): string {
  if (status === 'abandoned') {
    return 'Too few players were still taking part for it to go on.';
  }
  return winnerPower
    ? `${POWER_NAMES[winnerPower]} holds a majority of the supply centres.`
    : 'The game is over with no single winner.';
}
