import { useCallback, useEffect, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { isRetryable, problemMessage } from '../../api/errors';
import { Themed } from '../../components/Themed';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { useJoinGameByCode } from './hooks';

export function JoinLinkPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const join = useJoinGameByCode();
  const { mutate } = join;
  // Strict Mode runs effects twice in dev; joining is harmless twice, but once is enough.
  const sentFor = useRef<string | null>(null);

  const sendJoin = useCallback(() => {
    mutate(code, {
      onSuccess: (detail) => navigate(`/game/${detail.game.id}`, { replace: true }),
    });
  }, [code, mutate, navigate]);

  useEffect(() => {
    if (sentFor.current === code) {
      return;
    }
    sentFor.current = code;
    sendJoin();
  }, [code, sendJoin]);

  return (
    <Themed className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center">
      <Card className="pointer-events-auto flex w-80 flex-col items-center gap-3 bg-card/95 p-8 text-center shadow-xl backdrop-blur-sm">
        {join.error ? (
          <>
            <div className="text-base font-semibold text-foreground">Couldn't join that game</div>
            <p role="alert" className="text-sm text-muted-foreground">
              {problemMessage(join.error)}
            </p>
            {isRetryable(join.error) && (
              <Button size="sm" variant="outline" onClick={sendJoin}>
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
