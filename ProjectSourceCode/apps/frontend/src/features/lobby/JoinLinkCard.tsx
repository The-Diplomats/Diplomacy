import { Link } from 'react-router';

import { isRetryable, problemMessage } from '../../api/errors';
import { Themed } from '../../components/Themed';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';

type Props = {
  error: Error | null;
  onRetry: () => void;
};

export function JoinLinkCard({ error, onRetry }: Props) {
  return (
    <Themed className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center">
      <Card className="pointer-events-auto flex w-80 flex-col items-center gap-3 bg-card/95 p-8 text-center shadow-xl backdrop-blur-sm">
        {error ? (
          <>
            <div className="text-base font-semibold text-foreground">Couldn't join that game</div>
            <p role="alert" className="text-sm text-muted-foreground">
              {problemMessage(error)}
            </p>
            {isRetryable(error) && (
              <Button size="sm" variant="outline" onClick={onRetry}>
                Try again
              </Button>
            )}
            <Link to="/lobby" className="text-sm font-medium text-foreground underline">
              Back to the lobby
            </Link>
          </>
        ) : (
          <div className="text-sm text-muted-foreground">Joining game…</div>
        )}
      </Card>
    </Themed>
  );
}
