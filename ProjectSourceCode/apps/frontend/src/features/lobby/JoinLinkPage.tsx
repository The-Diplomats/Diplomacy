import { useCallback, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router';

import { useJoinGameByCode } from './hooks';
import { JoinLinkCard } from './JoinLinkCard';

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

  return <JoinLinkCard error={join.error} onRetry={sendJoin} />;
}
