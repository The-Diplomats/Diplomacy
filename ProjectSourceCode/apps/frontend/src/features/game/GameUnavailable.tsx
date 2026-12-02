import { Link } from 'react-router';

import { isRetryable, problemMessage } from '../../api/errors';
import { Themed } from '../../components/Themed';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { useBlurredBackdrop } from '../map/backdrop';
import { isGone } from './hooks';

type Props = {
  error: unknown;
  onRetry: () => void;
};

export function GameUnavailable({ error, onRetry }: Props) {
  useBlurredBackdrop();
  const notFound = isGone(error);

  return (
    <Themed className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center">
      <Card className="pointer-events-auto flex w-80 flex-col items-center gap-3 bg-card/95 p-8 text-center shadow-xl backdrop-blur-sm">
        <h1 className="text-base font-semibold text-foreground">
          {notFound ? 'Game not found' : "Couldn't load this game"}
        </h1>
        <p role="alert" className="text-sm text-muted-foreground">
          {notFound
            ? "It may have been cancelled, or it isn't open to you."
            : problemMessage(error)}
        </p>
        {isRetryable(error) && (
          <Button size="sm" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        )}
        <Link to="/lobby" className="text-sm font-medium text-foreground underline">
          Back to the lobby
        </Link>
      </Card>
    </Themed>
  );
}
