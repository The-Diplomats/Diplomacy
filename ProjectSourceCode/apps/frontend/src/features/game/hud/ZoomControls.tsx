import { ChevronDown, ChevronUp, Locate, Minus, Plus, Rotate3d } from 'lucide-react';

import { Button } from '../../../components/ui/button';
import { MAX_TILT_DEG } from '../../map/constants';
import type { Tilt } from '../../map/hooks/useTilt';

type Props = {
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onReset?: () => void;
  tilt?: Tilt;
};

export function ZoomControls({ onZoomIn, onZoomOut, onReset, tilt }: Props) {
  return (
    <div className="pointer-events-auto flex flex-col overflow-hidden rounded-full bg-card/95 shadow-lg ring-1 ring-border backdrop-blur-sm">
      <Button variant="ghost" size="icon" onClick={onZoomIn} aria-label="Zoom in">
        <Plus />
      </Button>
      <div className="mx-2 h-px bg-border" />
      <Button variant="ghost" size="icon" onClick={onZoomOut} aria-label="Zoom out">
        <Minus />
      </Button>
      <div className="mx-2 h-px bg-border" />
      <Button variant="ghost" size="icon" onClick={onReset} aria-label="Recenter map">
        <Locate />
      </Button>
      {tilt && (
        <>
          <div className="mx-2 h-px bg-border" />
          <Button
            variant="ghost"
            size="icon"
            onClick={tilt.tiltMore}
            disabled={tilt.angle >= MAX_TILT_DEG}
            aria-label="Tilt more"
            aria-keyshortcuts="Shift+ArrowUp"
            title="Tilt more (Shift+↑, or drag with the right mouse button)"
          >
            <ChevronUp />
          </Button>
          <div className="mx-2 h-px bg-border" />
          <Button
            variant="ghost"
            size="icon"
            onClick={tilt.tiltLess}
            disabled={tilt.angle <= 0}
            aria-label="Tilt less"
            aria-keyshortcuts="Shift+ArrowDown"
            title="Tilt less (Shift+↓)"
          >
            <ChevronDown />
          </Button>
          <div className="mx-2 h-px bg-border" />
          <Button
            variant="ghost"
            size="icon"
            onClick={tilt.toggle}
            aria-label="Tilt the board"
            aria-pressed={tilt.angle > 0}
            title={tilt.angle > 0 ? 'Lay the board flat' : 'Tilt the board'}
            className="aria-pressed:bg-muted aria-pressed:text-foreground"
          >
            <Rotate3d />
          </Button>
        </>
      )}
    </div>
  );
}
