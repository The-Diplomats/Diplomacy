import { useEffect, useState } from 'react';

import { LoadingScreen } from '../../components/LoadingScreen';
import { afterNextPaint } from '../../lib/after-paint';
import { HUDLayout } from './HUDLayout';

// Painting the board takes the browser about a second, and nothing else can paint meanwhile. So the
// loader goes on screen first, the board mounts under it after that paint, and the loader leaves
// once the board has painted too.
type Stage = 'loader' | 'board-under-loader' | 'board';

export function GameBoard() {
  const [stage, setStage] = useState<Stage>('loader');

  useEffect(() => {
    if (stage === 'board') {
      return;
    }
    return afterNextPaint(() => setStage(stage === 'loader' ? 'board-under-loader' : 'board'));
  }, [stage]);

  return (
    <>
      {stage !== 'loader' && <HUDLayout />}
      {stage !== 'board' && <LoadingScreen label="Loading the board" />}
    </>
  );
}
