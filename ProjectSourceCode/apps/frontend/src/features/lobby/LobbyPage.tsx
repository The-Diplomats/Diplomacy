import { BookOpen } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';

import { Themed } from '../../components/Themed';
import { Button } from '../../components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { UserMenu } from '../game/hud/UserMenu';
import { GameList } from './GameList';
import type { LobbyScope, LobbyState } from './hooks';
import { JoinByCodeForm } from './JoinByCodeForm';
import { NewGameDialog } from './NewGameDialog';

export function LobbyPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const scope: LobbyScope = searchParams.get('tab') === 'open' ? 'open' : 'mine';
  const state: LobbyState =
    scope === 'mine' && searchParams.get('show') === 'ended' ? 'ended' : 'ongoing';

  function showTab(next: LobbyScope) {
    setSearchParams(next === 'open' ? { tab: 'open' } : {}, { replace: true });
  }

  function showState(next: LobbyState) {
    setSearchParams(next === 'ended' ? { show: 'ended' } : {}, { replace: true });
  }

  return (
    <Themed className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center">
      <div
        className="relative flex flex-col overflow-y-auto"
        style={{
          aspectRatio: '2120 / 1427',
          width: 'min(100vw, calc(100vh * 2120 / 1427))',
          height: 'min(100vh, calc(100vw * 1427 / 2120))',
        }}
      >
        <div className="pointer-events-none absolute inset-0 bg-background/10" aria-hidden />

        <div className="pointer-events-auto absolute top-[3%] right-[2%] z-20">
          <UserMenu />
        </div>

        <main className="pointer-events-auto relative mx-auto flex w-full max-w-3xl flex-col gap-6 px-8 pt-[8%] pb-8">
          <div className="flex items-end justify-between">
            <div className="flex flex-col gap-1">
              <h2 className="text-2xl font-bold text-foreground">Games</h2>
              <p className="text-sm text-foreground/75">
                Join an active round or spin one up yourself.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Link
                to="/rules"
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-sm font-medium text-foreground shadow-xs transition-all hover:bg-muted"
              >
                <BookOpen className="h-4 w-4" />
                How to Play
              </Link>

              <NewGameDialog />
            </div>
          </div>

          <Tabs
            value={scope}
            onValueChange={(value) => showTab(value as LobbyScope)}
            className="gap-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <TabsList className="bg-card/95 shadow-sm">
                <TabsTrigger value="mine">My games</TabsTrigger>
                <TabsTrigger value="open">Open games</TabsTrigger>
              </TabsList>

              <JoinByCodeForm />
            </div>

            <TabsContent value="mine" className="flex flex-col gap-3">
              <div className="flex gap-1" role="group" aria-label="Which games">
                <StateButton
                  label="Ongoing"
                  active={state === 'ongoing'}
                  onClick={() => showState('ongoing')}
                />
                <StateButton
                  label="Ended"
                  active={state === 'ended'}
                  onClick={() => showState('ended')}
                />
              </div>
              <GameList scope="mine" state={state} emptyAction={<NewGameDialog />} />
            </TabsContent>

            <TabsContent value="open">
              <GameList scope="open" state="ongoing" emptyAction={<NewGameDialog />} />
            </TabsContent>
          </Tabs>
        </main>
      </div>
    </Themed>
  );
}

function StateButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      size="sm"
      variant={active ? 'secondary' : 'ghost'}
      aria-pressed={active}
      className={active ? 'shadow-sm' : 'text-foreground/70'}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}
