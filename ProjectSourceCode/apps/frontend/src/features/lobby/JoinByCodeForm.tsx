import { useState } from 'react';
import { useNavigate } from 'react-router';

import { problemMessage } from '../../api/errors';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useJoinGameByCode } from './hooks';

export function JoinByCodeForm() {
  const navigate = useNavigate();
  const join = useJoinGameByCode();
  const [code, setCode] = useState('');

  function handleSubmit(event: { preventDefault(): void }) {
    event.preventDefault();
    const trimmed = code.trim();
    if (trimmed === '' || join.isPending) {
      return;
    }
    join.mutate(trimmed, { onSuccess: (detail) => navigate(`/game/${detail.game.id}`) });
  }

  return (
    <form className="flex flex-col gap-1.5" onSubmit={handleSubmit}>
      <div className="flex items-center gap-2">
        <Input
          aria-label="Invite code"
          placeholder="Have an invite code?"
          value={code}
          disabled={join.isPending}
          maxLength={32}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="w-56 bg-card/95 font-mono uppercase placeholder:font-sans placeholder:normal-case"
          onChange={(event) => {
            setCode(event.target.value);
            join.reset();
          }}
        />
        <Button
          type="submit"
          variant="outline"
          className="bg-card/95"
          disabled={join.isPending || code.trim() === ''}
        >
          {join.isPending ? 'Joining…' : 'Join'}
        </Button>
      </div>
      {join.error && (
        <p role="alert" className="text-xs text-destructive">
          {problemMessage(join.error)}
        </p>
      )}
    </form>
  );
}
