import { problemMessage } from '../../../api/errors';
import { Button } from '../../../components/ui/button';

export function OrdersLoadFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs text-destructive">
      <span>Couldn't load your orders. {problemMessage(error)}</span>
      <Button variant="ghost" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
